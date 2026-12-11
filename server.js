// import modules
const express = require('express'); // Express framework
const path = require('path'); // to handle file dir paths

const app = express();

app.use(express.json()); // parse incoming JSON data for POST requests from frontend (not read-only)
app.use(express.static(path.join(__dirname, 'public'))); // configure server to serve static files from public dir (route def order matters)

// endpoint querying Free Dictionary API
app.get('/api/dictionary', async (request, response) => {
    const rawWord = (request.query.word || '').trim().toLowerCase();

    if (!rawWord) {
        return response.status(400).json({ error: 'word query parameter is required' });
    }

    try {
        const url = `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(rawWord)}`;
        const apiResponse = await fetch(url, { method: 'GET' });

        if (!apiResponse.ok) {
            return response.status(apiResponse.status).json({ error: 'word not found in dictionary api' });
        }

        const entries = await apiResponse.json();
        const firstEntry = Array.isArray(entries) ? entries[0] : null;
        const meanings = Array.isArray(firstEntry?.meanings) ? firstEntry.meanings : [];

        // find first meaning containing definition text
        let partOfSpeech = 'noun';
        let definition = '';
        let example = '';
        const synonyms = new Set();

        for (const meaning of meanings) {
            if (Array.isArray(meaning.synonyms)) {
                meaning.synonyms.forEach((syn) => {
                    if (syn && !syn.includes(' ')) synonyms.add(syn.toLowerCase());
                });
            }

            const defs = Array.isArray(meaning.definitions) ? meaning.definitions : [];
            for (const item of defs) {
                if (Array.isArray(item.synonyms)) {
                    item.synonyms.forEach((syn) => {
                        if (syn && !syn.includes(' ')) synonyms.add(syn.toLowerCase());
                    });
                }
                if (!definition && item.definition) {
                    definition = item.definition;
                    partOfSpeech = meaning.partOfSpeech || 'noun';
                    example = item.example || '';
                }
            }
        }

        if (!definition) {
            return response.status(404).json({ error: 'no definition available for requested word' });
        }

        synonyms.delete(rawWord);

        return response.json({
            word: firstEntry.word || rawWord,
            partOfSpeech,
            definition,
            example,
            synonyms: [...synonyms].slice(0, 6)
        });
    } catch (err) {
        console.error('error fetching dictionary data:', err);
        return response.status(500).json({ error: 'internal server error querying dictionary api' });
    }
});

// (optional) endpoint fetching upcoming assignments from Canvas
app.get('/api/canvas-assignments', async (request, response) => {
    const authHeader = request.headers.authorization;
    const rawDomain = (request.query.domain || '').trim();
    // remove protocol prefix + trailing slashes
    const domain = rawDomain.replace(/^https?:\/\//, '').replace(/\/+$/, '');

    if (!authHeader || !domain) {
        return response.status(400).json({ error: 'authorization header and canvas domain are required' });
    }

    try {
        const coursesRes = await fetch(`https://${domain}/api/v1/courses?enrollment_state=active`, {
            headers: { Authorization: authHeader }
        });

        if (!coursesRes.ok) {
            return response.status(coursesRes.status).json({ error: 'canvas authentication failed' });
        }

        const courses = await coursesRes.json();
        const upcomingTasks = [];

        for (const course of Array.isArray(courses) ? courses : []) {
            if (!course.id || !course.name) continue;

            const assignRes = await fetch(
                `https://${domain}/api/v1/courses/${course.id}/assignments?bucket=upcoming&per_page=10`,
                { headers: { Authorization: authHeader } }
            );

            if (!assignRes.ok) continue;
            const assignments = await assignRes.json();

            for (const item of Array.isArray(assignments) ? assignments : []) {
                upcomingTasks.push({
                    id: item.id,
                    title: item.name || 'Untitled Assignment',
                    courseName: course.name,
                    dueAt: item.due_at || null
                });
            }
        }

        // sort upcoming tasks chronologically by due date
        upcomingTasks.sort((a, b) => new Date(a.dueAt || '9999-12-31') - new Date(b.dueAt || '9999-12-31'));

        return response.json({ assignments: upcomingTasks });
    } catch (err) {
        console.error('error fetching canvas assignments:', err);
        return response.status(500).json({ error: 'internal server error connecting to canvas' });
    }
});

// route root path to index.html
app.get('/', (request, response) => {
    response.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// export app for Vercel
module.exports = app;

// listen for incoming HTTP network requests (if run locally)
if (require.main === module) { // require.main = entry point file executed by Node, module = current JS file; only true when run from terminal
    const PORT = process.env.PORT || 3000; // process.env.PORT = environment var PORT set by host provider, 3000 = fallback for when running on PC
    app.listen(PORT, () => {
        console.log(`Server running on http://localhost:${PORT}`);
    });
}