const timerDisplay = document.getElementById('timer-display');
const timerToggleBtn = document.getElementById('timer-toggle-btn');
const timerResetBtn = document.getElementById('timer-reset-btn');
const soundSelect = document.getElementById('sound-select');
const volumeSlider = document.getElementById('volume-slider');
const rhythmToggle = document.getElementById('rhythm-toggle');
const audioToggleBtn = document.getElementById('audio-toggle-btn');
const loadSampleBtn = document.getElementById('load-sample-btn');
const canvasDomainInput = document.getElementById('canvas-domain');
const canvasTokenInput = document.getElementById('canvas-token');
const syncCanvasBtn = document.getElementById('sync-canvas-btn');
const taskStatus = document.getElementById('task-status');
const newTaskInput = document.getElementById('new-task-input');
const addTaskBtn = document.getElementById('add-task-btn');
const taskList = document.getElementById('task-list');
const vocabInput = document.getElementById('vocab-input');
const lookupVocabBtn = document.getElementById('lookup-vocab-btn');
const vocabStatus = document.getElementById('vocab-status');
const flashcardBox = document.getElementById('flashcard-box');
const cardWord = document.getElementById('card-word');
const cardPos = document.getElementById('card-pos');
const cardDefinition = document.getElementById('card-definition');
const cardExample = document.getElementById('card-example');
const cardSynonyms = document.getElementById('card-synonyms');

// focus timer state
const DEFAULT_SECONDS = 25 * 60;
let remainingSeconds = DEFAULT_SECONDS;
let timerIntervalId = null;

// web audio API state
let audioCtx = null;
let masterGain = null;
let activeSource = null;
let rhythmOsc = null;
let rhythmGain = null;
let isAudioPlaying = false;

// task storage key + sample tasks
const STORAGE_KEY = 'study_mate_tasks_v1';
const SAMPLE_TASKS = [
    { id: 's1', title: 'Review key vocabulary and concepts', courseName: 'Study Session', dueAt: null, done: false },
    { id: 's2', title: 'Complete practice problems for unit test', courseName: 'Coursework', dueAt: null, done: false },
    { id: 's3', title: 'Summarize notes into study outline', courseName: 'Exam Prep', dueAt: null, done: false }
];

function loadSavedTasks() {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) return parsed;
        }
    } catch (_) {
        // fallback to sample tasks if local storage read fails
    }
    return SAMPLE_TASKS.map((t) => ({ ...t }));
}

let tasks = loadSavedTasks();

function saveTasks() {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
    } catch (_) {
        // ignore storage quota errors
    }
}

function formatTime(totalSeconds) {
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function renderTimer() {
    timerDisplay.textContent = formatTime(remainingSeconds);
}

function toggleTimer() {
    if (timerIntervalId) {
        clearInterval(timerIntervalId);
        timerIntervalId = null;
        timerToggleBtn.textContent = 'Start Timer';
        return;
    }

    timerToggleBtn.textContent = 'Pause Timer';
    timerIntervalId = setInterval(() => {
        if (remainingSeconds > 0) {
            remainingSeconds -= 1;
            renderTimer();
        } else {
            clearInterval(timerIntervalId);
            timerIntervalId = null;
            timerToggleBtn.textContent = 'Start Timer';
            taskStatus.textContent = 'Focus session finished! Take a short break.';
        }
    }, 1000);
}

function resetTimer() {
    clearInterval(timerIntervalId);
    timerIntervalId = null;
    remainingSeconds = DEFAULT_SECONDS;
    timerToggleBtn.textContent = 'Start Timer';
    renderTimer();
}

// generate brown or pink noise buffer
function createNoiseBuffer(ctx, noiseType) {
    const bufferSize = ctx.sampleRate * 3;
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const channelData = buffer.getChannelData(0);
    let lastOut = 0;
    let b0 = 0, b1 = 0, b2 = 0;

    for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        if (noiseType === 'brown') {
            channelData[i] = (lastOut + 0.02 * white) / 1.02;
            lastOut = channelData[i];
            channelData[i] *= 2.5;
        } else {
            b0 = 0.99765 * b0 + white * 0.099046;
            b1 = 0.96300 * b1 + white * 0.2965164;
            b2 = 0.57000 * b2 + white * 1.0526913;
            channelData[i] = (b0 + b1 + b2 + white * 0.1848) * 0.12;
        }
    }
    return buffer;
}

function stopSoundscape() {
    if (activeSource) {
        try {
            activeSource.stop();
            activeSource.disconnect();
        } catch (_) {
            // ignore already stopped node
        }
        activeSource = null;
    }
    if (rhythmOsc) {
        try {
            rhythmOsc.stop();
            rhythmOsc.disconnect();
        } catch (_) {
            // ignore already stopped node
        }
        rhythmOsc = null;
    }
    isAudioPlaying = false;
    audioToggleBtn.textContent = 'Play Soundscape';
}

function startSoundscape() {
    // create AudioContext inside user gesture handler (per browser audio policy?)
    if (!audioCtx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        audioCtx = new AudioCtx();
        masterGain = audioCtx.createGain();
        masterGain.gain.value = Number(volumeSlider.value);
        masterGain.connect(audioCtx.destination);
    }

    if (audioCtx.state === 'suspended') {
        audioCtx.resume();
    }

    stopSoundscape();
    const mode = soundSelect.value;

    if (mode === 'tone') {
        const osc = audioCtx.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = 432;
        osc.connect(masterGain);
        osc.start();
        activeSource = osc;
    } else {
        const noise = audioCtx.createBufferSource();
        noise.buffer = createNoiseBuffer(audioCtx, mode);
        noise.loop = true;

        // low-pass filter (keeps sound warm?)
        const filter = audioCtx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = mode === 'brown' ? 450 : 1200;

        noise.connect(filter);
        filter.connect(masterGain);
        noise.start();
        activeSource = noise;
    }

    // (optional) low-frequency pulse modulating @ 1 Hz
    if (rhythmToggle.checked) {
        rhythmOsc = audioCtx.createOscillator();
        rhythmGain = audioCtx.createGain();
        rhythmOsc.frequency.value = 1;
        rhythmGain.gain.value = 0.08;
        rhythmOsc.connect(rhythmGain);
        rhythmGain.connect(masterGain.gain);
        rhythmOsc.start();
    }

    isAudioPlaying = true;
    audioToggleBtn.textContent = 'Stop Soundscape';
}

function renderTasks() {
    taskList.innerHTML = '';

    tasks.forEach((task) => {
        const li = document.createElement('li');
        li.className = `task-item ${task.done ? 'done' : ''}`;

        const infoDiv = document.createElement('div');
        const titleEl = document.createElement('div');
        titleEl.className = 'task-title';
        titleEl.textContent = task.title;

        const metaEl = document.createElement('div');
        metaEl.className = 'task-meta';
        const dueLabel = task.dueAt ? ` • Due ${new Date(task.dueAt).toLocaleDateString()}` : '';
        metaEl.textContent = `${task.courseName}${dueLabel}`;

        infoDiv.appendChild(titleEl);
        infoDiv.appendChild(metaEl);

        const doneBtn = document.createElement('button');
        doneBtn.type = 'button';
        doneBtn.className = 'btn-secondary';
        doneBtn.textContent = task.done ? 'Undo' : 'Done';
        doneBtn.addEventListener('click', () => {
            task.done = !task.done;
            saveTasks();
            renderTasks();
        });

        li.appendChild(infoDiv);
        li.appendChild(doneBtn);
        taskList.appendChild(li);
    });
}

async function handleSyncCanvas() {
    const domain = canvasDomainInput.value.trim();
    const token = canvasTokenInput.value.trim();

    if (!domain || !token) {
        taskStatus.textContent = 'Enter both a Canvas domain and token, or use local tasks.';
        return;
    }

    syncCanvasBtn.disabled = true;
    taskStatus.textContent = 'Syncing upcoming Canvas assignments...';

    try {
        const res = await fetch(`/api/canvas-assignments?domain=${encodeURIComponent(domain)}`, {
            headers: { Authorization: `Bearer ${token}` }
        });
        const data = await res.json();

        if (!res.ok) {
            throw new Error(data.error || 'Failed to load Canvas assignments');
        }

        tasks = (data.assignments || []).map((item, idx) => ({
            id: String(item.id || idx),
            title: item.title,
            courseName: item.courseName,
            dueAt: item.dueAt,
            done: false
        }));

        saveTasks();
        renderTasks();
        taskStatus.textContent = `Synced ${tasks.length} upcoming Canvas assignments`;
    } catch (err) {
        taskStatus.textContent = `${err.message}. Keeping current task list.`;
    } finally {
        syncCanvasBtn.disabled = false;
    }
}

function handleAddTask() {
    const title = newTaskInput.value.trim();
    if (!title) return;

    tasks.unshift({
        id: String(Date.now()),
        title,
        courseName: 'Custom Task',
        dueAt: null,
        done: false
    });
    newTaskInput.value = '';
    saveTasks();
    renderTasks();
}

async function handleVocabLookup() {
    const word = vocabInput.value.trim();
    if (!word) return;

    lookupVocabBtn.disabled = true;
    vocabStatus.textContent = 'Fetching definition and flashcard details...';
    flashcardBox.classList.add('hidden');

    try {
        const res = await fetch(`/api/dictionary?word=${encodeURIComponent(word)}`);
        const data = await res.json();

        if (!res.ok) {
            throw new Error(data.error || 'Could not retrieve word definition');
        }

        cardWord.textContent = data.word;
        cardPos.textContent = data.partOfSpeech;
        cardDefinition.textContent = data.definition;
        cardExample.textContent = data.example ? `Example: "${data.example}"` : '';

        cardSynonyms.innerHTML = '';
        (data.synonyms || []).forEach((syn) => {
            const chip = document.createElement('span');
            chip.className = 'syn-chip';
            chip.textContent = syn;
            cardSynonyms.appendChild(chip);
        });

        flashcardBox.classList.remove('hidden');
        vocabStatus.textContent = '';
    } catch (err) {
        vocabStatus.textContent = err.message;
    } finally {
        lookupVocabBtn.disabled = false;
    }
}

timerToggleBtn.addEventListener('click', toggleTimer);
timerResetBtn.addEventListener('click', resetTimer);
audioToggleBtn.addEventListener('click', () => {
    if (isAudioPlaying) {
        stopSoundscape();
    } else {
        startSoundscape();
    }
});
soundSelect.addEventListener('change', () => {
    if (isAudioPlaying) startSoundscape();
});
rhythmToggle.addEventListener('change', () => {
    if (isAudioPlaying) startSoundscape();
});
volumeSlider.addEventListener('input', () => {
    if (masterGain) {
        masterGain.gain.value = Number(volumeSlider.value);
    }
});
loadSampleBtn.addEventListener('click', () => {
    tasks = SAMPLE_TASKS.map((t) => ({ ...t, done: false }));
    saveTasks();
    renderTasks();
    taskStatus.textContent = 'Loaded starter sample study tasks';
});
syncCanvasBtn.addEventListener('click', handleSyncCanvas);
addTaskBtn.addEventListener('click', handleAddTask);
newTaskInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') handleAddTask();
});
lookupVocabBtn.addEventListener('click', handleVocabLookup);
vocabInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') handleVocabLookup();
});

renderTimer();
renderTasks();