(() => {
    "use strict";

    // Storage Keys
    const STORAGE_KEY = "todo_tracker_v2";
    const LEGACY_STORAGE_KEY = "data";
    const THEME_KEY = "todo_theme";
    const GIST_TOKEN_KEY = "todo_gist_token";
    const GIST_ID_KEY = "todo_gist_id";
    const GIST_USER_KEY = "todo_gist_user";
    const GIST_FILENAME = "daily-todo-sync.json";
    const GIST_DESCRIPTION = "Daily To-Do Tracker Sync Data";
    const RING_CIRCUMFERENCE = 2 * Math.PI * 30; // r = 30 => ~188.495

    // DOM Elements
    const htmlEl = document.documentElement;
    const dateDisplayEl = document.getElementById("date-display");
    const syncStatusBtn = document.getElementById("sync-status-btn");
    const syncLabelEl = document.getElementById("sync-label");
    const syncNowBtn = document.getElementById("sync-now-btn");
    const themeToggleBtn = document.getElementById("theme-toggle-btn");

    const progressRingEl = document.getElementById("progress-ring-circle");
    const progressPercentEl = document.getElementById("progress-percent");
    const progressTitleEl = document.getElementById("progress-title");
    const progressSubEl = document.getElementById("progress-sub");
    const refreshCountdownEl = document.getElementById("refresh-countdown");
    const weekStripEl = document.getElementById("week-strip");

    const addForm = document.getElementById("add-form");
    const inputGroupEl = document.getElementById("input-group");
    const inputBox = document.getElementById("input-box");
    const modeButtons = document.querySelectorAll(".mode-btn");
    const formFeedbackEl = document.getElementById("form-feedback");

    const filterTabs = document.querySelectorAll(".filter-tab");
    const countAllEl = document.getElementById("count-all");
    const countDailyEl = document.getElementById("count-daily");
    const countOnceEl = document.getElementById("count-once");
    const countRemainingEl = document.getElementById("count-remaining");

    const listContainer = document.getElementById("list-container");
    const emptyStateEl = document.getElementById("empty-state");
    const emptyTitleEl = document.getElementById("empty-title");
    const emptyDescEl = document.getElementById("empty-desc");
    const resetTodayBtn = document.getElementById("reset-today-btn");
    const clearOnceBtn = document.getElementById("clear-once-btn");

    // Modal DOM
    const syncModal = document.getElementById("sync-modal");
    const closeSyncModalBtn = document.getElementById("close-sync-modal");
    const connectedBanner = document.getElementById("connected-banner");
    const ghAvatarEl = document.getElementById("gh-avatar");
    const ghUsernameEl = document.getElementById("gh-username");
    const ghGistInfoEl = document.getElementById("gh-gist-info");
    const syncForm = document.getElementById("sync-form");
    const gistTokenInput = document.getElementById("gist-token-input");
    const gistIdInput = document.getElementById("gist-id-input");
    const toggleTokenVisBtn = document.getElementById("toggle-token-vis");
    const syncFormMsgEl = document.getElementById("sync-form-msg");
    const connectSyncBtn = document.getElementById("connect-sync-btn");
    const disconnectSyncBtn = document.getElementById("disconnect-sync-btn");
    const toastContainer = document.getElementById("toast-container");

    // App State
    let state = loadState();
    let newTaskMode = "daily";
    let activeFilter = "all";
    let editingTaskId = null;
    let currentDateKey = getLocalDateKey();

    // Sync Runtime State
    let isSyncing = false;
    let pendingSyncAfterCurrent = false;
    let syncDebounceTimer = null;
    let lastSyncAttemptAt = 0;
    let lastSyncedAt = null;
    let syncStateMode = getStoredToken() ? "idle" : "local";

    // ---------- Date Utilities ----------
    function pad2(num) {
        return String(num).padStart(2, "0");
    }

    function getLocalDateKey(date = new Date()) {
        return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
    }

    function getOffsetDateKey(offsetDays) {
        const d = new Date();
        d.setDate(d.getDate() + offsetDays);
        return getLocalDateKey(d);
    }

    function formatDisplayDate(date = new Date()) {
        return date.toLocaleDateString(undefined, {
            weekday: "long",
            month: "short",
            day: "numeric"
        });
    }

    function getTimeUntilMidnightText() {
        const now = new Date();
        const midnight = new Date(now);
        midnight.setHours(24, 0, 0, 0);
        const diffMs = Math.max(0, midnight - now);
        const hours = Math.floor(diffMs / 3600000);
        const mins = Math.floor((diffMs % 3600000) / 60000);
        return `Resets in ${hours}h ${mins}m`;
    }

    // ---------- ID & Persistence ----------
    function createId() {
        if (window.crypto && typeof window.crypto.randomUUID === "function") {
            return window.crypto.randomUUID();
        }
        return `t_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
    }

    function createEmptyState() {
        return {
            version: 2,
            tasks: [],
            deletedIds: {},
            history: {}
        };
    }

    function migrateLegacyTasks() {
        const rawLegacy = localStorage.getItem(LEGACY_STORAGE_KEY);
        if (!rawLegacy || !rawLegacy.trim()) return [];

        try {
            const doc = new DOMParser().parseFromString(`<ul>${rawLegacy}</ul>`, "text/html");
            const items = Array.from(doc.querySelectorAll("li"));
            const todayKey = getLocalDateKey();
            const now = Date.now();

            return items
                .map((li, idx) => {
                    const clone = li.cloneNode(true);
                    clone.querySelectorAll("span").forEach((s) => s.remove());
                    const text = (clone.textContent || "").trim();
                    if (!text) return null;
                    const wasChecked = li.classList.contains("checked");
                    return {
                        id: createId(),
                        text,
                        mode: "daily",
                        completed: false,
                        completedDate: wasChecked ? todayKey : null,
                        prevCompletedDate: null,
                        streak: wasChecked ? 1 : 0,
                        prevStreak: 0,
                        bestStreak: wasChecked ? 1 : 0,
                        createdAt: now + idx,
                        updatedAt: now + idx
                    };
                })
                .filter(Boolean);
        } catch {
            return [];
        }
    }

    function normalizeTask(task) {
        const mode = task.mode === "once" ? "once" : "daily";
        return {
            id: String(task.id || createId()),
            text: String(task.text || "").trim(),
            mode,
            completed: Boolean(task.completed),
            completedDate: task.completedDate || null,
            prevCompletedDate: task.prevCompletedDate || null,
            streak: Number.isFinite(task.streak) ? task.streak : 0,
            prevStreak: Number.isFinite(task.prevStreak) ? task.prevStreak : 0,
            bestStreak: Number.isFinite(task.bestStreak) ? task.bestStreak : 0,
            createdAt: Number.isFinite(task.createdAt) ? task.createdAt : Date.now(),
            updatedAt: Number.isFinite(task.updatedAt) ? task.updatedAt : Date.now()
        };
    }

    function normalizeState(raw) {
        const base = createEmptyState();
        if (!raw || typeof raw !== "object") return base;

        base.tasks = Array.isArray(raw.tasks)
            ? raw.tasks.map(normalizeTask).filter((t) => t.text.length > 0)
            : [];
        base.deletedIds = raw.deletedIds && typeof raw.deletedIds === "object" ? { ...raw.deletedIds } : {};
        base.history = raw.history && typeof raw.history === "object" ? { ...raw.history } : {};
        pruneOldMetadata(base);
        return base;
    }

    function pruneOldMetadata(targetState) {
        const cutoffMs = Date.now() - 30 * 24 * 60 * 60 * 1000;
        for (const [id, deletedAt] of Object.entries(targetState.deletedIds)) {
            if (!Number.isFinite(deletedAt) || deletedAt < cutoffMs) {
                delete targetState.deletedIds[id];
            }
        }

        const historyCutoffKey = getOffsetDateKey(-35);
        for (const dateKey of Object.keys(targetState.history)) {
            if (dateKey < historyCutoffKey) {
                delete targetState.history[dateKey];
            }
        }
    }

    function loadState() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            if (raw) {
                return normalizeState(JSON.parse(raw));
            }
        } catch {
            // Fall through to legacy migration / clean state
        }

        const fresh = createEmptyState();
        const migrated = migrateLegacyTasks();
        if (migrated.length > 0) {
            fresh.tasks = migrated;
            localStorage.setItem(STORAGE_KEY, JSON.stringify(fresh));
        }
        return fresh;
    }

    function saveState({ sync = true } = {}) {
        updateTodayHistory();
        pruneOldMetadata(state);
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
        if (sync && getStoredToken()) {
            scheduleSync();
        }
    }

    // ---------- Task Helpers ----------
    function isTaskDoneToday(task, todayKey = currentDateKey) {
        if (task.mode === "daily") {
            return task.completedDate === todayKey;
        }
        return Boolean(task.completed);
    }

    function getActiveStreak(task, todayKey = currentDateKey, yesterdayKey = getOffsetDateKey(-1)) {
        if (task.mode !== "daily") return 0;
        if (task.completedDate === todayKey || task.completedDate === yesterdayKey) {
            return task.streak || 0;
        }
        return 0;
    }

    function updateTodayHistory() {
        const todayKey = currentDateKey;
        const dailyTasks = state.tasks.filter((t) => t.mode === "daily");
        const done = dailyTasks.filter((t) => isTaskDoneToday(t, todayKey)).length;
        state.history[todayKey] = {
            done,
            total: dailyTasks.length,
            updatedAt: Date.now()
        };
    }

    // ---------- Theme ----------
    function initTheme() {
        const savedTheme = localStorage.getItem(THEME_KEY);
        const prefersDark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
        applyTheme(savedTheme || (prefersDark ? "dark" : "light"));
    }

    function applyTheme(theme) {
        htmlEl.setAttribute("data-theme", theme);
        localStorage.setItem(THEME_KEY, theme);
        const themeMeta = document.querySelector('meta[name="theme-color"]');
        if (themeMeta) {
            themeMeta.setAttribute("content", theme === "dark" ? "#090d16" : "#6366f1");
        }
    }

    // ---------- Toasts & Feedback ----------
    function showToast(message) {
        const toast = document.createElement("div");
        toast.className = "toast";
        toast.textContent = message;
        toastContainer.appendChild(toast);
        setTimeout(() => {
            toast.remove();
        }, 3200);
    }

    function showFormError(message) {
        formFeedbackEl.textContent = message;
        inputGroupEl.classList.remove("shake");
        void inputGroupEl.offsetWidth;
        inputGroupEl.classList.add("shake");
    }

    function clearFormError() {
        formFeedbackEl.textContent = "";
        inputGroupEl.classList.remove("shake");
    }

    // ---------- Task Actions ----------
    function addTask(rawText, mode) {
        const text = rawText.trim();
        if (!text) {
            showFormError("Please type a task before adding.");
            inputBox.focus();
            return false;
        }

        clearFormError();
        const now = Date.now();
        state.tasks.push({
            id: createId(),
            text,
            mode,
            completed: false,
            completedDate: null,
            prevCompletedDate: null,
            streak: 0,
            prevStreak: 0,
            bestStreak: 0,
            createdAt: now,
            updatedAt: now
        });

        saveState();
        render();
        return true;
    }

    function toggleTask(taskId) {
        const task = state.tasks.find((t) => t.id === taskId);
        if (!task) return;

        const todayKey = currentDateKey;
        const yesterdayKey = getOffsetDateKey(-1);

        if (task.mode === "daily") {
            if (task.completedDate === todayKey) {
                task.completedDate = task.prevCompletedDate || null;
                task.streak = task.prevStreak || 0;
            } else {
                task.prevCompletedDate = task.completedDate || null;
                task.prevStreak = task.streak || 0;
                const nextStreak = task.completedDate === yesterdayKey ? (task.streak || 0) + 1 : 1;
                task.completedDate = todayKey;
                task.streak = nextStreak;
                task.bestStreak = Math.max(task.bestStreak || 0, nextStreak);
            }
        } else {
            task.completed = !task.completed;
        }

        task.updatedAt = Date.now();
        saveState();
        render();
    }

    function toggleTaskMode(taskId) {
        const task = state.tasks.find((t) => t.id === taskId);
        if (!task) return;

        const todayKey = currentDateKey;
        if (task.mode === "daily") {
            task.completed = task.completedDate === todayKey;
            task.mode = "once";
            showToast("Changed to One-time task");
        } else {
            task.mode = "daily";
            if (task.completed) {
                task.prevCompletedDate = task.completedDate || null;
                task.prevStreak = task.streak || 0;
                task.completedDate = todayKey;
                task.streak = Math.max(task.streak || 0, 1);
                task.bestStreak = Math.max(task.bestStreak || 0, task.streak);
            } else {
                task.completedDate = null;
            }
            showToast("Changed to Daily recurring task");
        }

        task.updatedAt = Date.now();
        saveState();
        render();
    }

    function updateTaskText(taskId, newText) {
        const trimmed = newText.trim();
        const task = state.tasks.find((t) => t.id === taskId);
        editingTaskId = null;

        if (!task) {
            render();
            return;
        }

        if (trimmed && trimmed !== task.text) {
            task.text = trimmed;
            task.updatedAt = Date.now();
            saveState();
        }
        render();
    }

    function deleteTask(taskId) {
        const index = state.tasks.findIndex((t) => t.id === taskId);
        if (index === -1) return;

        state.tasks.splice(index, 1);
        state.deletedIds[taskId] = Date.now();
        if (editingTaskId === taskId) {
            editingTaskId = null;
        }
        saveState();
        render();
    }

    function resetTodayDailyTasks() {
        const todayKey = currentDateKey;
        let changed = 0;

        for (const task of state.tasks) {
            if (task.mode === "daily" && task.completedDate === todayKey) {
                task.completedDate = task.prevCompletedDate || null;
                task.streak = task.prevStreak || 0;
                task.updatedAt = Date.now();
                changed += 1;
            }
        }

        if (changed > 0) {
            saveState();
            render();
            showToast(`Reset ${changed} daily ${changed === 1 ? "task" : "tasks"} for today`);
        } else {
            showToast("All daily tasks are already unchecked today");
        }
    }

    function clearCompletedOnceTasks() {
        const now = Date.now();
        const remaining = [];
        let removed = 0;

        for (const task of state.tasks) {
            if (task.mode === "once" && task.completed) {
                state.deletedIds[task.id] = now;
                removed += 1;
            } else {
                remaining.push(task);
            }
        }

        if (removed > 0) {
            state.tasks = remaining;
            saveState();
            render();
            showToast(`Cleared ${removed} completed one-time ${removed === 1 ? "task" : "tasks"}`);
        }
    }

    // ---------- Rendering ----------
    function getFilteredTasks() {
        const todayKey = currentDateKey;
        return state.tasks.filter((task) => {
            if (activeFilter === "daily") return task.mode === "daily";
            if (activeFilter === "once") return task.mode === "once";
            if (activeFilter === "remaining") return !isTaskDoneToday(task, todayKey);
            return true;
        });
    }

    function renderHeaderAndProgress() {
        const now = new Date();
        dateDisplayEl.textContent = formatDisplayDate(now);
        refreshCountdownEl.title = `Daily tasks uncheck automatically at midnight (${getTimeUntilMidnightText()})`;
        refreshCountdownEl.textContent = `↻ ${getTimeUntilMidnightText()}`;

        const dailyTasks = state.tasks.filter((t) => t.mode === "daily");
        const onceTasks = state.tasks.filter((t) => t.mode === "once");
        const remainingCount = state.tasks.filter((t) => !isTaskDoneToday(t)).length;

        const dailyDone = dailyTasks.filter((t) => isTaskDoneToday(t)).length;
        const dailyTotal = dailyTasks.length;

        // If no daily tasks exist yet, fall back progress ring to all tasks
        const basisTotal = dailyTotal > 0 ? dailyTotal : state.tasks.length;
        const basisDone = dailyTotal > 0
            ? dailyDone
            : state.tasks.filter((t) => isTaskDoneToday(t)).length;

        const pct = basisTotal === 0 ? 0 : Math.round((basisDone / basisTotal) * 100);
        const offset = RING_CIRCUMFERENCE - (pct / 100) * RING_CIRCUMFERENCE;
        progressRingEl.style.strokeDashoffset = String(offset);
        progressRingEl.classList.toggle("complete", basisTotal > 0 && basisDone === basisTotal);
        progressPercentEl.textContent = `${pct}%`;

        if (basisTotal === 0) {
            progressTitleEl.textContent = "Build your daily routine";
            progressSubEl.textContent = "Add tasks once and track them every day";
        } else if (basisDone === basisTotal) {
            progressTitleEl.textContent = "All caught up for today!";
            progressSubEl.textContent = dailyTotal > 0
                ? `${dailyDone} of ${dailyTotal} daily tasks completed`
                : `${basisDone} of ${basisTotal} tasks completed`;
        } else {
            progressTitleEl.textContent = "Today's Progress";
            progressSubEl.textContent = dailyTotal > 0
                ? `${dailyDone} of ${dailyTotal} daily tasks completed`
                : `${basisDone} of ${basisTotal} tasks completed`;
        }

        // Counts
        countAllEl.textContent = String(state.tasks.length);
        countDailyEl.textContent = String(dailyTasks.length);
        countOnceEl.textContent = String(onceTasks.length);
        countRemainingEl.textContent = String(remainingCount);

        // Footer buttons
        const hasCheckedDaily = dailyDone > 0;
        const hasCompletedOnce = onceTasks.some((t) => t.completed);
        resetTodayBtn.hidden = dailyTotal === 0 || !hasCheckedDaily;
        clearOnceBtn.hidden = !hasCompletedOnce;

        renderWeekStrip();
    }

    function renderWeekStrip() {
        weekStripEl.innerHTML = "";
        updateTodayHistory();

        for (let offset = -6; offset <= 0; offset++) {
            const key = getOffsetDateKey(offset);
            const [y, m, d] = key.split("-").map(Number);
            const dateObj = new Date(y, m - 1, d);
            const dayChar = dateObj.toLocaleDateString(undefined, { weekday: "narrow" });
            const record = state.history[key];

            const wrap = document.createElement("div");
            wrap.className = "day-dot-wrap";

            const dot = document.createElement("span");
            dot.className = "day-dot";
            if (offset === 0) dot.classList.add("today");

            if (record && record.total > 0 && record.done > 0) {
                dot.classList.add(record.done >= record.total ? "full" : "partial");
                dot.title = `${key}: ${record.done}/${record.total} daily tasks`;
            } else {
                dot.title = `${key}: No daily completions recorded`;
            }

            const label = document.createElement("span");
            label.className = "day-label";
            label.textContent = dayChar;

            wrap.appendChild(dot);
            wrap.appendChild(label);
            weekStripEl.appendChild(wrap);
        }
    }

    function createSvgIcon(pathD) {
        const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        svg.setAttribute("viewBox", "0 0 24 24");
        svg.setAttribute("fill", "none");
        svg.setAttribute("stroke", "currentColor");
        svg.setAttribute("stroke-width", "2");
        svg.setAttribute("stroke-linecap", "round");
        svg.setAttribute("stroke-linejoin", "round");
        svg.setAttribute("aria-hidden", "true");

        const paths = Array.isArray(pathD) ? pathD : [pathD];
        for (const d of paths) {
            const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
            path.setAttribute("d", d);
            svg.appendChild(path);
        }
        return svg;
    }

    function renderTaskItem(task) {
        const done = isTaskDoneToday(task);
        const streak = getActiveStreak(task);

        const li = document.createElement("li");
        li.className = `task-item${done ? " checked" : ""}`;
        li.dataset.id = task.id;

        // Checkbox button
        const checkBtn = document.createElement("button");
        checkBtn.type = "button";
        checkBtn.className = "task-check-btn";
        checkBtn.setAttribute("aria-label", done ? `Mark "${task.text}" as incomplete` : `Mark "${task.text}" as done`);
        checkBtn.addEventListener("click", () => toggleTask(task.id));

        const circle = document.createElement("span");
        circle.className = "check-circle";
        circle.appendChild(createSvgIcon("M20 6 9 17l-5-5"));
        checkBtn.appendChild(circle);
        li.appendChild(checkBtn);

        // Task body
        const body = document.createElement("div");
        body.className = "task-body";

        if (editingTaskId === task.id) {
            const editInput = document.createElement("input");
            editInput.type = "text";
            editInput.className = "task-edit-input";
            editInput.value = task.text;
            editInput.maxLength = 180;
            editInput.setAttribute("aria-label", "Edit task");

            let committed = false;
            const commit = () => {
                if (committed) return;
                committed = true;
                updateTaskText(task.id, editInput.value);
            };

            editInput.addEventListener("keydown", (e) => {
                if (e.key === "Enter") {
                    e.preventDefault();
                    commit();
                } else if (e.key === "Escape") {
                    committed = true;
                    editingTaskId = null;
                    render();
                }
            });
            editInput.addEventListener("blur", commit);
            body.appendChild(editInput);
            requestAnimationFrame(() => {
                editInput.focus();
                editInput.select();
            });
        } else {
            body.addEventListener("click", () => toggleTask(task.id));

            const titleEl = document.createElement("div");
            titleEl.className = "task-title";
            titleEl.textContent = task.text;
            body.appendChild(titleEl);

            const metaEl = document.createElement("div");
            metaEl.className = "task-meta";

            const modeBadge = document.createElement("span");
            modeBadge.className = `badge ${task.mode === "daily" ? "badge-daily" : "badge-once"}`;
            modeBadge.textContent = task.mode === "daily" ? "↻ Daily" : "1× One-time";
            metaEl.appendChild(modeBadge);

            if (streak > 0) {
                const streakBadge = document.createElement("span");
                streakBadge.className = "badge badge-streak";
                streakBadge.textContent = `🔥 ${streak}d streak`;
                streakBadge.title = `Best streak: ${task.bestStreak || streak} days`;
                metaEl.appendChild(streakBadge);
            }

            body.appendChild(metaEl);
        }

        li.appendChild(body);

        // Action buttons
        const actions = document.createElement("div");
        actions.className = "task-actions";

        const switchModeBtn = document.createElement("button");
        switchModeBtn.type = "button";
        switchModeBtn.className = "task-action-btn";
        switchModeBtn.title = task.mode === "daily" ? "Switch to One-time task" : "Switch to Daily recurring task";
        switchModeBtn.setAttribute("aria-label", switchModeBtn.title);
        switchModeBtn.appendChild(
            createSvgIcon([
                "M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8",
                "M3 3v5h5",
                "M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16",
                "M16 16h5v5"
            ])
        );
        switchModeBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            toggleTaskMode(task.id);
        });

        const editBtn = document.createElement("button");
        editBtn.type = "button";
        editBtn.className = "task-action-btn";
        editBtn.title = "Edit task";
        editBtn.setAttribute("aria-label", `Edit "${task.text}"`);
        editBtn.appendChild(createSvgIcon(["M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"]));
        editBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            editingTaskId = task.id;
            render();
        });

        const deleteBtn = document.createElement("button");
        deleteBtn.type = "button";
        deleteBtn.className = "task-action-btn delete";
        deleteBtn.title = "Delete task";
        deleteBtn.setAttribute("aria-label", `Delete "${task.text}"`);
        deleteBtn.appendChild(createSvgIcon(["M3 6h18", "M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6", "M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"]));
        deleteBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            deleteTask(task.id);
        });

        actions.appendChild(switchModeBtn);
        actions.appendChild(editBtn);
        actions.appendChild(deleteBtn);
        li.appendChild(actions);

        return li;
    }

    function render() {
        renderHeaderAndProgress();

        const filtered = getFilteredTasks();
        listContainer.innerHTML = "";

        if (filtered.length === 0) {
            emptyStateEl.hidden = false;
            if (state.tasks.length === 0) {
                emptyTitleEl.textContent = "No tasks yet";
                emptyDescEl.textContent = "Add your everyday routines once and track them every day automatically.";
            } else if (activeFilter === "remaining") {
                emptyTitleEl.textContent = "Nothing remaining!";
                emptyDescEl.textContent = "You completed every task in your list for today.";
            } else {
                emptyTitleEl.textContent = "No tasks in this view";
                emptyDescEl.textContent = "Switch tabs or add a new task above.";
            }
        } else {
            emptyStateEl.hidden = true;
            // Show unchecked tasks first while preserving creation order within groups
            const sorted = [...filtered].sort((a, b) => {
                const aDone = isTaskDoneToday(a) ? 1 : 0;
                const bDone = isTaskDoneToday(b) ? 1 : 0;
                if (aDone !== bDone) return aDone - bDone;
                return (a.createdAt || 0) - (b.createdAt || 0);
            });

            const fragment = document.createDocumentFragment();
            for (const task of sorted) {
                fragment.appendChild(renderTaskItem(task));
            }
            listContainer.appendChild(fragment);
        }

        renderSyncIndicator();
    }

    // ---------- GitHub Gist Sync ----------
    function getStoredToken() {
        return (localStorage.getItem(GIST_TOKEN_KEY) || "").trim();
    }

    function getStoredGistId() {
        return (localStorage.getItem(GIST_ID_KEY) || "").trim();
    }

    function getStoredUser() {
        try {
            const raw = localStorage.getItem(GIST_USER_KEY);
            return raw ? JSON.parse(raw) : null;
        } catch {
            return null;
        }
    }

    function renderSyncIndicator() {
        const hasToken = Boolean(getStoredToken());
        syncNowBtn.hidden = !hasToken;
        syncNowBtn.classList.toggle("spinning", isSyncing);

        if (!hasToken) {
            syncStatusBtn.dataset.state = "local";
            syncLabelEl.textContent = "Local Only";
            return;
        }

        if (isSyncing) {
            syncStatusBtn.dataset.state = "syncing";
            syncLabelEl.textContent = "Syncing...";
        } else if (syncStateMode === "error") {
            syncStatusBtn.dataset.state = "error";
            syncLabelEl.textContent = "Sync Error";
        } else if (lastSyncedAt) {
            syncStatusBtn.dataset.state = "synced";
            syncLabelEl.textContent = "Synced";
        } else {
            syncStatusBtn.dataset.state = "synced";
            syncLabelEl.textContent = "Connected";
        }
    }

    function updateModalConnectionUI() {
        const token = getStoredToken();
        const gistId = getStoredGistId();
        const user = getStoredUser();

        gistTokenInput.value = token;
        gistIdInput.value = gistId;
        disconnectSyncBtn.hidden = !token;

        if (token && user) {
            connectedBanner.hidden = false;
            ghAvatarEl.src = user.avatar_url || "images/icon.png";
            ghAvatarEl.alt = `${user.login} avatar`;
            ghUsernameEl.textContent = `@${user.login}`;
            ghGistInfoEl.textContent = gistId ? `Private Gist • ${gistId.slice(0, 10)}...` : "Private Gist ready";
        } else {
            connectedBanner.hidden = true;
        }
    }

    async function githubRequest(path, token, options = {}) {
        const response = await fetch(`https://api.github.com${path}`, {
            ...options,
            cache: "no-store",
            headers: {
                Accept: "application/vnd.github+json",
                Authorization: `Bearer ${token}`,
                "X-GitHub-Api-Version": "2022-11-28",
                ...(options.body ? { "Content-Type": "application/json" } : {}),
                ...(options.headers || {})
            }
        });

        if (!response.ok) {
            let detail = `GitHub API error (${response.status})`;
            try {
                const errJson = await response.json();
                if (errJson && errJson.message) detail = errJson.message;
            } catch {
                // Ignore JSON parse error
            }
            const err = new Error(detail);
            err.status = response.status;
            throw err;
        }

        return response.json();
    }

    function mergeStates(local, remoteRaw) {
        const remote = normalizeState(remoteRaw);
        const merged = createEmptyState();

        // Merge deletedIds tombstones
        const allDeletedIds = new Set([
            ...Object.keys(local.deletedIds),
            ...Object.keys(remote.deletedIds)
        ]);
        for (const id of allDeletedIds) {
            const localDel = local.deletedIds[id] || 0;
            const remoteDel = remote.deletedIds[id] || 0;
            merged.deletedIds[id] = Math.max(localDel, remoteDel);
        }

        // Merge tasks by ID using latest updatedAt, respecting deletions
        const taskMap = new Map();
        for (const t of [...local.tasks, ...remote.tasks]) {
            const deletedAt = merged.deletedIds[t.id] || 0;
            if (deletedAt >= (t.updatedAt || 0)) continue;

            const existing = taskMap.get(t.id);
            if (!existing || (t.updatedAt || 0) > (existing.updatedAt || 0)) {
                taskMap.set(t.id, normalizeTask(t));
            }
        }
        merged.tasks = Array.from(taskMap.values()).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));

        // Merge daily history
        const allDates = new Set([...Object.keys(local.history), ...Object.keys(remote.history)]);
        for (const dateKey of allDates) {
            const lRec = local.history[dateKey];
            const rRec = remote.history[dateKey];
            if (!lRec) {
                merged.history[dateKey] = rRec;
            } else if (!rRec) {
                merged.history[dateKey] = lRec;
            } else {
                merged.history[dateKey] = (rRec.updatedAt || 0) > (lRec.updatedAt || 0) ? rRec : lRec;
            }
        }

        pruneOldMetadata(merged);
        return merged;
    }

    function statesEqual(a, b) {
        return JSON.stringify({
            tasks: a.tasks,
            deletedIds: a.deletedIds,
            history: a.history
        }) === JSON.stringify({
            tasks: b.tasks,
            deletedIds: b.deletedIds,
            history: b.history
        });
    }

    async function findOrCreateGist(token, preferredGistId) {
        if (preferredGistId) {
            try {
                const specific = await githubRequest(`/gists/${encodeURIComponent(preferredGistId)}`, token);
                return { gist: specific, created: false };
            } catch (err) {
                if (err.status !== 404) throw err;
                localStorage.removeItem(GIST_ID_KEY);
            }
        }

        const gists = await githubRequest("/gists?per_page=100", token);
        const existing = gists.find((g) => g.files && Object.prototype.hasOwnProperty.call(g.files, GIST_FILENAME));

        if (existing) {
            const fullGist = await githubRequest(`/gists/${existing.id}`, token);
            return { gist: fullGist, created: false };
        }

        const payload = JSON.stringify(state, null, 2);
        const createdGist = await githubRequest("/gists", token, {
            method: "POST",
            body: JSON.stringify({
                description: GIST_DESCRIPTION,
                public: false,
                files: {
                    [GIST_FILENAME]: {
                        content: payload
                    }
                }
            })
        });
        return { gist: createdGist, created: true };
    }

    async function syncWithGist({ interactive = false } = {}) {
        const token = getStoredToken();
        if (!token) {
            syncStateMode = "local";
            renderSyncIndicator();
            return false;
        }

        if (isSyncing) {
            pendingSyncAfterCurrent = true;
            return false;
        }

        isSyncing = true;
        lastSyncAttemptAt = Date.now();
        syncStateMode = "syncing";
        renderSyncIndicator();

        try {
            let user = getStoredUser();
            if (!user || interactive) {
                user = await githubRequest("/user", token);
                localStorage.setItem(GIST_USER_KEY, JSON.stringify({
                    login: user.login,
                    avatar_url: user.avatar_url
                }));
            }

            const { gist, created } = await findOrCreateGist(token, getStoredGistId());
            localStorage.setItem(GIST_ID_KEY, gist.id);

            if (!created) {
                const fileEntry = gist.files && gist.files[GIST_FILENAME];
                let remoteContent = fileEntry ? fileEntry.content : null;

                if (fileEntry && fileEntry.truncated && fileEntry.raw_url) {
                    const rawRes = await fetch(fileEntry.raw_url, { cache: "no-store" });
                    remoteContent = await rawRes.text();
                }

                let remoteState = createEmptyState();
                if (remoteContent && remoteContent.trim()) {
                    try {
                        remoteState = normalizeState(JSON.parse(remoteContent));
                    } catch {
                        remoteState = createEmptyState();
                    }
                }

                const merged = mergeStates(state, remoteState);
                state = merged;
                updateTodayHistory();
                localStorage.setItem(STORAGE_KEY, JSON.stringify(state));

                if (!statesEqual(merged, remoteState)) {
                    await githubRequest(`/gists/${gist.id}`, token, {
                        method: "PATCH",
                        body: JSON.stringify({
                            files: {
                                [GIST_FILENAME]: {
                                    content: JSON.stringify(state, null, 2)
                                }
                            }
                        })
                    });
                }
            }

            lastSyncedAt = new Date();
            syncStateMode = "synced";
            render();
            updateModalConnectionUI();

            if (interactive) {
                showToast("Synced with GitHub Gist!");
            }
            return true;
        } catch (err) {
            syncStateMode = "error";
            renderSyncIndicator();
            if (interactive) {
                throw err;
            }
            return false;
        } finally {
            isSyncing = false;
            renderSyncIndicator();
            if (pendingSyncAfterCurrent) {
                pendingSyncAfterCurrent = false;
                scheduleSync(300);
            }
        }
    }

    function scheduleSync(delayMs = 1100) {
        clearTimeout(syncDebounceTimer);
        syncDebounceTimer = setTimeout(() => {
            syncWithGist({ interactive: false });
        }, delayMs);
    }

    // ---------- Modal Helpers ----------
    function openSyncModal() {
        syncFormMsgEl.textContent = "";
        syncFormMsgEl.className = "sync-form-msg";
        updateModalConnectionUI();
        syncModal.hidden = false;
    }

    function closeSyncModal() {
        syncModal.hidden = true;
    }

    // ---------- Midnight Refresh Watcher ----------
    function checkDayRollover() {
        const nowKey = getLocalDateKey();
        if (nowKey !== currentDateKey) {
            currentDateKey = nowKey;
            saveState();
            render();
            showToast("Good morning! Daily tasks refreshed for today.");
        } else {
            refreshCountdownEl.textContent = `↻ ${getTimeUntilMidnightText()}`;
        }
    }

    // ---------- Event Listeners ----------
    themeToggleBtn.addEventListener("click", () => {
        const current = htmlEl.getAttribute("data-theme") === "dark" ? "dark" : "light";
        applyTheme(current === "dark" ? "light" : "dark");
    });

    modeButtons.forEach((btn) => {
        btn.addEventListener("click", () => {
            newTaskMode = btn.dataset.mode === "once" ? "once" : "daily";
            modeButtons.forEach((b) => b.classList.toggle("active", b === btn));
            inputBox.placeholder = newTaskMode === "daily"
                ? "Add a daily habit or task..."
                : "Add a one-time task...";
            inputBox.focus();
        });
    });

    addForm.addEventListener("submit", (e) => {
        e.preventDefault();
        if (addTask(inputBox.value, newTaskMode)) {
            inputBox.value = "";
        }
    });

    inputBox.addEventListener("input", () => {
        if (formFeedbackEl.textContent) clearFormError();
    });

    filterTabs.forEach((tab) => {
        tab.addEventListener("click", () => {
            activeFilter = tab.dataset.filter || "all";
            filterTabs.forEach((t) => {
                const isSelected = t === tab;
                t.classList.toggle("active", isSelected);
                t.setAttribute("aria-selected", String(isSelected));
            });
            render();
        });
    });

    resetTodayBtn.addEventListener("click", resetTodayDailyTasks);
    clearOnceBtn.addEventListener("click", clearCompletedOnceTasks);

    syncStatusBtn.addEventListener("click", openSyncModal);
    closeSyncModalBtn.addEventListener("click", closeSyncModal);
    syncModal.addEventListener("click", (e) => {
        if (e.target === syncModal) closeSyncModal();
    });

    syncNowBtn.addEventListener("click", async () => {
        const ok = await syncWithGist({ interactive: false });
        showToast(ok ? "Tasks synced across devices!" : "Sync failed — check your token in Sync settings.");
    });

    toggleTokenVisBtn.addEventListener("click", () => {
        const isPw = gistTokenInput.type === "password";
        gistTokenInput.type = isPw ? "text" : "password";
        toggleTokenVisBtn.textContent = isPw ? "Hide" : "Show";
    });

    syncForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const token = gistTokenInput.value.trim();
        const customGistId = gistIdInput.value.trim();

        if (!token) {
            syncFormMsgEl.textContent = "Please paste your GitHub Personal Access Token.";
            syncFormMsgEl.className = "sync-form-msg error";
            return;
        }

        connectSyncBtn.disabled = true;
        connectSyncBtn.textContent = "Connecting...";
        syncFormMsgEl.textContent = "Connecting to GitHub Gists...";
        syncFormMsgEl.className = "sync-form-msg";

        const prevToken = getStoredToken();
        const prevGistId = getStoredGistId();

        localStorage.setItem(GIST_TOKEN_KEY, token);
        if (customGistId) {
            localStorage.setItem(GIST_ID_KEY, customGistId);
        } else if (token !== prevToken) {
            localStorage.removeItem(GIST_ID_KEY);
        }

        try {
            await syncWithGist({ interactive: true });
            syncFormMsgEl.textContent = "Connected! Your laptop and mobile will stay in sync.";
            syncFormMsgEl.className = "sync-form-msg success";
            setTimeout(closeSyncModal, 850);
        } catch (err) {
            // Roll back on invalid token
            if (prevToken) {
                localStorage.setItem(GIST_TOKEN_KEY, prevToken);
            } else {
                localStorage.removeItem(GIST_TOKEN_KEY);
            }
            if (prevGistId) {
                localStorage.setItem(GIST_ID_KEY, prevGistId);
            } else {
                localStorage.removeItem(GIST_ID_KEY);
            }
            syncStateMode = prevToken ? "error" : "local";
            renderSyncIndicator();
            syncFormMsgEl.textContent = `Could not connect: ${err.message}. Check that the token has "gist" permission.`;
            syncFormMsgEl.className = "sync-form-msg error";
        } finally {
            connectSyncBtn.disabled = false;
            connectSyncBtn.textContent = "Connect & Sync";
        }
    });

    disconnectSyncBtn.addEventListener("click", () => {
        localStorage.removeItem(GIST_TOKEN_KEY);
        localStorage.removeItem(GIST_ID_KEY);
        localStorage.removeItem(GIST_USER_KEY);
        gistTokenInput.value = "";
        gistIdInput.value = "";
        lastSyncedAt = null;
        syncStateMode = "local";
        updateModalConnectionUI();
        renderSyncIndicator();
        showToast("Disconnected sync on this device (local tasks kept)");
    });

    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && !syncModal.hidden) {
            closeSyncModal();
        }
    });

    document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") {
            checkDayRollover();
            if (getStoredToken() && Date.now() - lastSyncAttemptAt > 5000) {
                syncWithGist({ interactive: false });
            }
        }
    });

    window.addEventListener("focus", () => {
        checkDayRollover();
        if (getStoredToken() && Date.now() - lastSyncAttemptAt > 5000) {
            syncWithGist({ interactive: false });
        }
    });

    // ---------- Initialize ----------
    initTheme();
    render();
    setInterval(checkDayRollover, 30000);

    if (getStoredToken()) {
        syncWithGist({ interactive: false });
    }
})();
