/**
 * WebTarsus Dashboard JavaScript
 * Handles all dashboard functionality
 */

// ============================================
// DOM ELEMENTS
// ============================================

const DOM = {
    // Navigation
    navItems: document.querySelectorAll('.nav-item'),
    tabContents: document.querySelectorAll('.tab-content'),

    // Header
    pageTitle: document.getElementById('pageTitle'),
    workflowCount: document.getElementById('workflowCount'),
    searchInput: document.getElementById('searchInput'),
    importBtn: document.getElementById('importBtn'),
    exportAllBtn: document.getElementById('exportAllBtn'),
    importFile: document.getElementById('importFile'),

    // Sidebar
    recordBtn: document.getElementById('recordBtn'),
    newWorkflowBtn: document.getElementById('newWorkflowBtn'),

    // Workflows
    workflowsGrid: document.getElementById('workflowsGrid'),
    emptyState: document.getElementById('emptyState'),
    emptyRecordBtn: document.getElementById('emptyRecordBtn'),

    // Detail Panel
    detailPanel: document.getElementById('detailPanel'),
    closeDetailBtn: document.getElementById('closeDetailBtn'),
    detailTitle: document.getElementById('detailTitle'),
    detailSteps: document.getElementById('detailSteps'),
    detailDate: document.getElementById('detailDate'),
    detailLastRun: document.getElementById('detailLastRun'),
    stepsTimeline: document.getElementById('stepsTimeline'),
    runWorkflowBtn: document.getElementById('runWorkflowBtn'),
    editWorkflowBtn: document.getElementById('editWorkflowBtn'),
    duplicateWorkflowBtn: document.getElementById('duplicateWorkflowBtn'),

    // Scrape Tab
    collectionSelect: document.getElementById('collectionSelect'),
    newCollectionBtn: document.getElementById('newCollectionBtn'),
    deleteCollectionBtn: document.getElementById('deleteCollectionBtn'),
    scrapeTableHead: document.getElementById('scrapeTableHead'),
    scrapeTableBody: document.getElementById('scrapeTableBody'),
    tableEmpty: document.getElementById('tableEmpty'),
    exportTxt: document.getElementById('exportTxt'),
    exportCsv: document.getElementById('exportCsv'),
    exportJson: document.getElementById('exportJson'),

    // Toast
    toastContainer: document.getElementById('toastContainer')
};

// ============================================
// STATE
// ============================================

let selectedWorkflow = null;
let automations = [];

// ============================================
// INITIALIZATION
// ============================================

document.addEventListener('DOMContentLoaded', () => {
    setupNavigation();
    setupEventListeners();
    loadWorkflows();
    loadCollections();
});

function setupNavigation() {
    DOM.navItems.forEach(item => {
        item.addEventListener('click', (e) => {
            e.preventDefault();
            const tab = item.dataset.tab;
            switchTab(tab);
        });
    });
}

function switchTab(tabName) {
    // Update nav
    DOM.navItems.forEach(item => {
        item.classList.toggle('active', item.dataset.tab === tabName);
    });

    // Update content
    DOM.tabContents.forEach(content => {
        content.classList.toggle('active', content.id === tabName + 'Tab');
    });

    const titles = {
        workflows: 'Workflows',
        aiAgent: 'AI Agent',
        scrape: 'Scraped Data',
        history: 'Execution History',
        settings: 'Settings'
    };
    DOM.pageTitle.textContent = titles[tabName] || 'Dashboard';

    // Hide detail panel when switching tabs
    DOM.detailPanel.classList.add('hidden');
    selectedWorkflow = null;
}

function setupEventListeners() {
    // Recording
    DOM.recordBtn.addEventListener('click', startRecording);
    DOM.emptyRecordBtn.addEventListener('click', startRecording);

    // Import/Export
    DOM.importBtn.addEventListener('click', () => DOM.importFile.click());
    DOM.importFile.addEventListener('change', handleImport);
    DOM.exportAllBtn.addEventListener('click', exportAll);

    // Search
    DOM.searchInput.addEventListener('input', debounce(filterWorkflows, 300));

    // Detail Panel
    DOM.closeDetailBtn.addEventListener('click', closeDetail);
    DOM.runWorkflowBtn.addEventListener('click', runSelectedWorkflow);
    DOM.editWorkflowBtn.addEventListener('click', editSelectedWorkflow);
    DOM.duplicateWorkflowBtn.addEventListener('click', duplicateSelectedWorkflow);

    // Scrape Tab
    DOM.collectionSelect.addEventListener('change', handleCollectionChange);
    DOM.newCollectionBtn.addEventListener('click', createNewCollection);
    DOM.deleteCollectionBtn.addEventListener('click', deleteCollection);
    DOM.exportTxt.addEventListener('click', () => exportScrape('txt'));
    DOM.exportCsv.addEventListener('click', () => exportScrape('csv'));
    DOM.exportJson.addEventListener('click', () => exportScrape('json'));
}

// ============================================
// WORKFLOWS
// ============================================

async function loadWorkflows() {
    const result = await chrome.storage.local.get(['automations']);
    automations = result.automations || [];
    renderWorkflows(automations);
}

function renderWorkflows(workflows) {
    DOM.workflowCount.textContent = `${workflows.length} automation${workflows.length !== 1 ? 's' : ''}`;

    if (workflows.length === 0) {
        DOM.workflowsGrid.innerHTML = '';
        DOM.emptyState.style.display = 'block';
        return;
    }

    DOM.emptyState.style.display = 'none';

    DOM.workflowsGrid.innerHTML = workflows.map(workflow => `
        <div class="workflow-card ${selectedWorkflow?.id === workflow.id ? 'selected' : ''}" 
             data-id="${workflow.id}"
             onclick="selectWorkflow('${workflow.id}')">
            <div class="card-header">
                <div>
                    <div class="card-title">${escapeHtml(workflow.name)}</div>
                    <div class="card-date">${workflow.date || 'Unknown date'}</div>
                </div>
                <button class="card-menu" onclick="event.stopPropagation(); showCardMenu('${workflow.id}')">⋮</button>
            </div>
            <div class="card-stats">
                <div class="stat">
                    <span class="stat-icon">🎯</span>
                    <span>${workflow.events?.length || 0} steps</span>
                </div>
                <div class="stat">
                    <span class="stat-icon">⏱️</span>
                    <span>~${Math.ceil((workflow.events?.length || 0) * 2 / 60)} min</span>
                </div>
            </div>
            <div class="card-actions">
                <button class="btn-card run" onclick="event.stopPropagation(); runWorkflow('${workflow.id}')">▶ Run</button>
                <button class="btn-card" onclick="event.stopPropagation(); editWorkflow('${workflow.id}')">✏️ Edit</button>
                <button class="btn-card" onclick="event.stopPropagation(); duplicateWorkflow('${workflow.id}')">📄</button>
                <button class="btn-card danger" onclick="event.stopPropagation(); deleteWorkflow('${workflow.id}')">🗑️</button>
            </div>
        </div>
    `).join('');
}

function filterWorkflows() {
    const query = DOM.searchInput.value.toLowerCase().trim();
    if (!query) {
        renderWorkflows(automations);
        return;
    }
    const filtered = automations.filter(a =>
        a.name.toLowerCase().includes(query)
    );
    renderWorkflows(filtered);
}

// ============================================
// WORKFLOW ACTIONS
// ============================================

window.selectWorkflow = function (id) {
    selectedWorkflow = automations.find(a => a.id === id);
    if (!selectedWorkflow) return;

    // Update card selection
    document.querySelectorAll('.workflow-card').forEach(card => {
        card.classList.toggle('selected', card.dataset.id === id);
    });

    // Show detail panel
    showDetailPanel(selectedWorkflow);
};

function showDetailPanel(workflow) {
    DOM.detailTitle.textContent = workflow.name;
    DOM.detailSteps.textContent = workflow.events?.length || 0;
    DOM.detailDate.textContent = workflow.date || '-';
    DOM.detailLastRun.textContent = workflow.lastRun || 'Never';

    // Render steps timeline
    const events = workflow.events || [];
    DOM.stepsTimeline.innerHTML = events.slice(0, 10).map((event, i) => {
        const icon = getEventIcon(event.type);
        return `
            <div class="step-item">
                <div class="step-num">${i + 1}</div>
                <span>${icon}</span>
                <span class="step-type">${event.type}</span>
                <span style="color: var(--text-muted); overflow: hidden; text-overflow: ellipsis;">
                    ${escapeHtml(event.selector || event.url || '').substring(0, 30)}...
                </span>
            </div>
        `;
    }).join('');

    if (events.length > 10) {
        DOM.stepsTimeline.innerHTML += `
            <div class="step-item" style="justify-content: center; color: var(--text-muted);">
                ... and ${events.length - 10} more steps
            </div>
        `;
    }

    DOM.detailPanel.classList.remove('hidden');
}

function closeDetail() {
    DOM.detailPanel.classList.add('hidden');
    selectedWorkflow = null;
    document.querySelectorAll('.workflow-card').forEach(card => {
        card.classList.remove('selected');
    });
}

window.runWorkflow = async function (id) {
    const workflow = automations.find(a => a.id === id);
    if (!workflow) return;

    showToast('Starting workflow: ' + workflow.name, 'success');

    chrome.runtime.sendMessage({
        action: 'playAutomation',
        automation: workflow
    });
};

function runSelectedWorkflow() {
    if (selectedWorkflow) {
        runWorkflow(selectedWorkflow.id);
    }
}

window.editWorkflow = function (id) {
    chrome.tabs.create({
        url: chrome.runtime.getURL(`editor.html?id=${id}`)
    });
};

function editSelectedWorkflow() {
    if (selectedWorkflow) {
        editWorkflow(selectedWorkflow.id);
    }
}

window.duplicateWorkflow = async function (id) {
    const workflow = automations.find(a => a.id === id);
    if (!workflow) return;

    const duplicated = {
        ...JSON.parse(JSON.stringify(workflow)),
        id: Date.now().toString(),
        name: workflow.name + ' (Copy)',
        date: new Date().toLocaleDateString()
    };

    automations.push(duplicated);
    await chrome.storage.local.set({ automations });
    renderWorkflows(automations);
    showToast('Workflow duplicated!', 'success');
};

function duplicateSelectedWorkflow() {
    if (selectedWorkflow) {
        duplicateWorkflow(selectedWorkflow.id);
    }
}

window.deleteWorkflow = async function (id) {
    if (!confirm('Delete this workflow?')) return;

    automations = automations.filter(a => a.id !== id);
    await chrome.storage.local.set({ automations });
    renderWorkflows(automations);
    closeDetail();
    showToast('Workflow deleted', 'success');
};

// ============================================
// RECORDING
// ============================================

async function startRecording() {
    chrome.runtime.sendMessage({ action: 'startRecording' }, () => {
        showToast('Recording started! Interact with the page.', 'success');
    });
}

// ============================================
// IMPORT/EXPORT
// ============================================

async function handleImport(event) {
    const file = event.target.files[0];
    if (!file) return;

    try {
        const text = await file.text();
        const data = JSON.parse(text);

        let imported = [];
        if (data.automations && Array.isArray(data.automations)) {
            imported = data.automations;
        } else if (Array.isArray(data)) {
            imported = data;
        } else if (data.id && data.events) {
            imported = [data];
        }

        imported.forEach(auto => {
            auto.id = Date.now().toString() + Math.random().toString(36).substr(2, 9);
            auto.name = (auto.name || 'Imported') + ' (Imported)';
            automations.push(auto);
        });

        await chrome.storage.local.set({ automations });
        renderWorkflows(automations);
        showToast(`Imported ${imported.length} workflow(s)!`, 'success');
    } catch (err) {
        showToast('Failed to import: ' + err.message, 'error');
    }

    event.target.value = '';
}

function exportAll() {
    const data = { automations, exportedAt: new Date().toISOString() };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);

    const a = document.createElement('a');
    a.href = url;
    a.download = `WebTarsus-backup-${new Date().toISOString().split('T')[0]}.json`;
    a.click();
    URL.revokeObjectURL(url);

    showToast('All workflows exported!', 'success');
}

// ============================================
// SCRAPE
// ============================================

async function loadCollections() {
    chrome.runtime.sendMessage({ action: 'getCollections' }, (response) => {
        if (!response) return;

        const collections = response.collections || {};
        const active = response.active;

        DOM.collectionSelect.innerHTML = '';

        const names = Object.keys(collections);
        if (names.length === 0) {
            DOM.collectionSelect.innerHTML = '<option value="">No collections</option>';
            DOM.tableEmpty.style.display = 'block';
            document.getElementById('scrapeTable').style.display = 'none';
            return;
        }

        names.forEach(name => {
            const option = document.createElement('option');
            option.value = name;
            option.textContent = `${name} (${collections[name].rows.length} rows)`;
            if (name === active) option.selected = true;
            DOM.collectionSelect.appendChild(option);
        });

        renderScrapeTable(collections[active || names[0]]);
    });
}

function handleCollectionChange() {
    const name = DOM.collectionSelect.value;
    if (name) {
        chrome.runtime.sendMessage({ action: 'setActiveCollection', name }, loadCollections);
    }
}

function renderScrapeTable(collection) {
    if (!collection || collection.rows.length === 0) {
        DOM.tableEmpty.style.display = 'block';
        document.getElementById('scrapeTable').style.display = 'none';
        return;
    }

    DOM.tableEmpty.style.display = 'none';
    document.getElementById('scrapeTable').style.display = 'table';

    const columns = collection.columns.filter(c => !c.startsWith('_'));

    DOM.scrapeTableHead.innerHTML = '<tr>' +
        columns.map(col => `<th>${col}</th>`).join('') +
        '</tr>';

    DOM.scrapeTableBody.innerHTML = collection.rows.map(row => {
        return '<tr>' + columns.map(col => {
            const val = row[col] || '';
            return `<td title="${escapeHtml(val)}">${escapeHtml(val)}</td>`;
        }).join('') + '</tr>';
    }).join('');
}

function createNewCollection() {
    const name = prompt('Enter collection name:');
    if (name && name.trim()) {
        chrome.runtime.sendMessage({ action: 'createCollection', name: name.trim() }, (response) => {
            if (response.success) {
                loadCollections();
                showToast('Collection created!', 'success');
            }
        });
    }
}

function deleteCollection() {
    const name = DOM.collectionSelect.value;
    if (name && confirm(`Delete collection "${name}"?`)) {
        chrome.runtime.sendMessage({ action: 'deleteCollection', name }, () => {
            loadCollections();
            showToast('Collection deleted', 'success');
        });
    }
}

function exportScrape(format) {
    const name = DOM.collectionSelect.value;
    if (!name) return;

    chrome.runtime.sendMessage({ action: 'exportCollection', name, format }, (result) => {
        if (result && result.content) {
            const blob = new Blob([result.content], { type: result.mimeType });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `${name.replace(/[^a-z0-9]/gi, '_')}.${result.extension}`;
            a.click();
            URL.revokeObjectURL(url);
            showToast(`Exported as ${format.toUpperCase()}!`, 'success');
        }
    });
}

// ============================================
// UTILITIES
// ============================================

function escapeHtml(text) {
    if (!text) return '';
    return text.replace(/[&<>"']/g, m => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[m] || m);
}

function getEventIcon(type) {
    const icons = {
        'click': '🖱️',
        'change': '✏️',
        'navigate': '🌐',
        'keypress': '⌨️',
        'blur': '📤'
    };
    return icons[type] || '⚡';
}

function debounce(fn, delay) {
    let timeout;
    return function (...args) {
        clearTimeout(timeout);
        timeout = setTimeout(() => fn.apply(this, args), delay);
    };
}

function showToast(message, type = 'info') {
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.innerHTML = `${type === 'success' ? '✅' : type === 'error' ? '❌' : 'ℹ️'} ${message}`;
    DOM.toastContainer.appendChild(toast);

    setTimeout(() => {
        toast.style.opacity = '0';
        setTimeout(() => toast.remove(), 300);
    }, 3000);
}


// ============================================
// AI CHAT INTEGRATION
// ============================================

const AI = {
    client: null,
    mode: 'fullAuto', // 'fullAuto', 'browser', or 'editor'
    selectedWorkflow: null,

    // Per-mode chat history storage (HTML strings)
    chatHistories: {
        fullAuto: null,    // null = show default welcome
        browser: null,
        editor: null,
    },

    // DOM elements
    statusDot: document.getElementById('aiStatusDot'),
    statusText: document.getElementById('aiStatusText'),
    connectBtn: document.getElementById('aiConnectBtn'),
    stopBtn: document.getElementById('aiStopBtn'),
    clearBtn: document.getElementById('aiClearBtn'),
    messages: document.getElementById('aiMessages'),
    input: document.getElementById('aiInput'),
    sendBtn: document.getElementById('aiSendBtn'),
    modeBrowserBtn: document.getElementById('modeBrowserBtn'),
    modeEditorBtn: document.getElementById('modeEditorBtn'),
    modeFullAutoBtn: document.getElementById('modeFullAutoBtn'),
    workflowSelector: document.getElementById('aiWorkflowSelector'),
    workflowSelect: document.getElementById('aiWorkflowSelect'),
    aiEditBtn: document.getElementById('aiEditWorkflowBtn'),
};

/**
 * Initialize AI chat functionality
 */
function initAIChat() {
    AI.client = new AIChatClient();

    // Set up callbacks
    AI.client.onConnected = () => {
        AI.statusDot.className = 'ai-status-dot connected';
        AI.statusText.textContent = 'Connected';
        AI.connectBtn.textContent = '🔌 Disconnect';
        addAIMessage('system', '✅ Connected to AI backend. Ready to go!');
    };

    AI.client.onDisconnected = () => {
        AI.statusDot.className = 'ai-status-dot disconnected';
        AI.statusText.textContent = 'Disconnected';
        AI.connectBtn.textContent = '🔌 Connect';
    };

    AI.client.onMessage = (msg) => {
        handleAIMessage(msg);
    };

    AI.client.onError = (err) => {
        addAIMessage('error', `Connection error: ${err.message || 'Unknown error'}. Is the backend running?`);
    };

    // Event listeners
    AI.connectBtn.addEventListener('click', toggleAIConnection);
    AI.stopBtn.addEventListener('click', stopAITask);
    AI.clearBtn.addEventListener('click', clearAIChat);
    AI.sendBtn.addEventListener('click', sendAIMessage);

    AI.input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            sendAIMessage();
        }
    });

    // Auto-grow textarea
    AI.input.addEventListener('input', () => {
        AI.input.style.height = 'auto';
        AI.input.style.height = Math.min(AI.input.scrollHeight, 120) + 'px';
    });

    // Mode switcher
    AI.modeFullAutoBtn.addEventListener('click', () => setAIMode('fullAuto'));
    AI.modeBrowserBtn.addEventListener('click', () => setAIMode('browser'));
    AI.modeEditorBtn.addEventListener('click', () => setAIMode('editor'));

    // AI Edit button in detail panel
    if (AI.aiEditBtn) {
        AI.aiEditBtn.addEventListener('click', () => {
            if (selectedWorkflow) {
                setAIMode('editor');
                AI.selectedWorkflow = selectedWorkflow;
                // Switch to AI Agent tab
                document.querySelector('[data-tab="aiAgent"]').click();
                // Pre-select the workflow
                AI.workflowSelect.value = selectedWorkflow.id;
                addAIMessage('system', `📋 Loaded workflow: "${selectedWorkflow.name}" (${selectedWorkflow.events.length} steps). What would you like to change?`);
            }
        });
    }
}

/**
 * Connect or disconnect from the AI backend
 */
async function toggleAIConnection() {
    if (AI.client.isConnected()) {
        AI.client.disconnect();
    } else {
        AI.statusDot.className = 'ai-status-dot connecting';
        AI.statusText.textContent = 'Connecting...';
        try {
            await AI.client.connect();
        } catch (err) {
            AI.statusDot.className = 'ai-status-dot disconnected';
            AI.statusText.textContent = 'Disconnected';
            addAIMessage('error', 'Failed to connect. Make sure the backend is running:\n  cd WebTarsus_backend\n  python main.py');
        }
    }
}

/**
 * Switch between Browser Agent and Workflow Editor modes
 */
function setAIMode(mode) {
    const prevMode = AI.mode;

    // Save current mode's chat
    if (prevMode !== mode) {
        AI.chatHistories[prevMode] = AI.messages.innerHTML;
    }

    AI.mode = mode;

    AI.modeFullAutoBtn.classList.toggle('active', mode === 'fullAuto');
    AI.modeBrowserBtn.classList.toggle('active', mode === 'browser');
    AI.modeEditorBtn.classList.toggle('active', mode === 'editor');
    AI.workflowSelector.classList.toggle('hidden', mode !== 'editor');

    // Restore target mode's chat (or show welcome if first time)
    if (AI.chatHistories[mode] !== null) {
        AI.messages.innerHTML = AI.chatHistories[mode];
    } else {
        // First time opening this mode — show a welcome message
        AI.messages.innerHTML = '';
        const welcomeMessages = {
            fullAuto: '🚀 <strong>Full AI Auto</strong> — Describe what you want done and the AI handles everything autonomously in your Chrome.\n\nExample: "Go to flipkart and search for vivo phones and find the first 5 prices"',
            browser: '🔧 <strong>Browser Tools</strong> — Step-by-step mode. AI plans and you see each tool call.\n\nExample: "Navigate to google.com and type hello"',
            editor: '✏️ <strong>Workflow Editor</strong> — Select a recorded workflow and tell me how to modify it.\n\nExample: "Make the date field use yesterday\'s date"',
        };
        addAIMessage('system', welcomeMessages[mode]);
        AI.chatHistories[mode] = AI.messages.innerHTML;
    }

    // Scroll to bottom
    AI.messages.scrollTop = AI.messages.scrollHeight;

    if (mode === 'fullAuto') {
        AI.input.placeholder = 'Describe what you want done — AI handles everything autonomously...';
    } else if (mode === 'editor') {
        loadAIWorkflowOptions();
        AI.input.placeholder = 'Tell the AI how to modify the workflow...';
    } else {
        AI.input.placeholder = 'Tell the AI what to do step-by-step...';
    }
}

/**
 * Clear chat for the CURRENT mode only
 */
function clearAIChat() {
    AI.messages.innerHTML = '';
    AI.chatHistories[AI.mode] = null;  // Reset to show welcome on next visit
    setAIMode(AI.mode);  // Re-trigger to show welcome
}

/**
 * Load workflows into the editor mode selector
 */
async function loadAIWorkflowOptions() {
    const result = await chrome.storage.local.get(['automations']);
    const automations = result.automations || [];

    AI.workflowSelect.innerHTML = '<option value="">Select a workflow to edit...</option>';
    automations.forEach(a => {
        const opt = document.createElement('option');
        opt.value = a.id;
        opt.textContent = `${a.name} (${a.events.length} steps)`;
        AI.workflowSelect.appendChild(opt);
    });

    // Listen for selection changes
    AI.workflowSelect.onchange = () => {
        const id = AI.workflowSelect.value;
        if (id) {
            AI.selectedWorkflow = automations.find(a => a.id === id);
            addAIMessage('system', `📋 Selected: "${AI.selectedWorkflow.name}" (${AI.selectedWorkflow.events.length} steps). What would you like to change?`);
        } else {
            AI.selectedWorkflow = null;
        }
    };
}

/**
 * Send a message to the AI
 */
function sendAIMessage() {
    const text = AI.input.value.trim();
    if (!text) return;

    if (!AI.client.isConnected()) {
        addAIMessage('error', 'Not connected to AI backend. Click "Connect" first.');
        return;
    }

    // Add user message to chat
    addAIMessage('user', text);

    // Clear input
    AI.input.value = '';
    AI.input.style.height = 'auto';

    // Send based on mode
    // Show stop button
    AI.stopBtn.classList.remove('hidden');
    if (AI.mode === 'fullAuto') {
        AI.client.sendFullAuto(text);
    } else if (AI.mode === 'browser') {
        AI.client.sendBrowserTask(text);
    } else {
        if (!AI.selectedWorkflow) {
            addAIMessage('error', 'Please select a workflow to edit first.');
            return;
        }
        AI.client.sendEditWorkflow(text, AI.selectedWorkflow);
    }
}

/**
 * Handle incoming message from AI backend
 */
function handleAIMessage(msg) {
    const { type, content, workflow } = msg;

    // Hide stop button when task ends
    if (type === 'message' || type === 'error' || type === 'complete') {
        AI.stopBtn.classList.add('hidden');
    }

    if (type === 'workflow_update' && workflow) {
        // Show workflow update with accept/reject buttons
        addWorkflowUpdateMessage(content, workflow);
    } else {
        addAIMessage(type, content);
    }
}

/**
 * Stop the currently running AI task
 */
function stopAITask() {
    if (AI.client.isConnected()) {
        AI.client.sendStop();
        addAIMessage('system', '⏹️ Stopping task...');
        AI.stopBtn.classList.add('hidden');
    }
}

/**
 * Add a message to the chat UI
 */
function addAIMessage(type, content) {
    const msgDiv = document.createElement('div');
    msgDiv.className = `ai-msg ${type}`;

    const contentDiv = document.createElement('div');
    contentDiv.className = 'ai-msg-content';

    // System messages can contain HTML (welcome messages)
    if (type === 'system') {
        contentDiv.innerHTML = content.replace(/\n/g, '<br>');
    } else {
        contentDiv.textContent = content;
    }

    msgDiv.appendChild(contentDiv);
    AI.messages.appendChild(msgDiv);

    // Auto-scroll to bottom
    AI.messages.scrollTop = AI.messages.scrollHeight;
}

/**
 * Add a workflow update message with accept/reject buttons
 */
function addWorkflowUpdateMessage(content, updatedWorkflow) {
    const msgDiv = document.createElement('div');
    msgDiv.className = 'ai-msg workflow_update';

    const contentDiv = document.createElement('div');
    contentDiv.className = 'ai-msg-content';

    const textP = document.createElement('p');
    textP.textContent = content;
    contentDiv.appendChild(textP);

    // Accept/Reject buttons
    const actionsDiv = document.createElement('div');
    actionsDiv.className = 'workflow-update-actions';

    const acceptBtn = document.createElement('button');
    acceptBtn.className = 'btn-accept';
    acceptBtn.textContent = '✅ Accept Changes';
    acceptBtn.onclick = async () => {
        await applyWorkflowUpdate(updatedWorkflow);
        acceptBtn.disabled = true;
        rejectBtn.disabled = true;
        acceptBtn.textContent = '✅ Applied!';
        addAIMessage('system', '✅ Changes saved to your workflow!');
    };

    const rejectBtn = document.createElement('button');
    rejectBtn.className = 'btn-reject';
    rejectBtn.textContent = '❌ Reject';
    rejectBtn.onclick = () => {
        acceptBtn.disabled = true;
        rejectBtn.disabled = true;
        rejectBtn.textContent = '❌ Rejected';
        addAIMessage('system', 'Changes discarded. You can try again with different instructions.');
    };

    actionsDiv.appendChild(acceptBtn);
    actionsDiv.appendChild(rejectBtn);
    contentDiv.appendChild(actionsDiv);

    msgDiv.appendChild(contentDiv);
    AI.messages.appendChild(msgDiv);
    AI.messages.scrollTop = AI.messages.scrollHeight;
}

/**
 * Apply an AI-modified workflow back to Chrome storage
 */
async function applyWorkflowUpdate(updatedWorkflow) {
    try {
        const result = await chrome.storage.local.get(['automations']);
        const automations = result.automations || [];

        const index = automations.findIndex(a => a.id === updatedWorkflow.id);
        if (index !== -1) {
            automations[index] = updatedWorkflow;
        } else {
            // Couldn't find by ID — update the selected one
            if (AI.selectedWorkflow) {
                const idx = automations.findIndex(a => a.id === AI.selectedWorkflow.id);
                if (idx !== -1) {
                    updatedWorkflow.id = AI.selectedWorkflow.id;
                    automations[idx] = updatedWorkflow;
                }
            }
        }

        await chrome.storage.local.set({ automations });
        AI.selectedWorkflow = updatedWorkflow;

        // Refresh the workflows grid
        loadWorkflows();
    } catch (err) {
        console.error('Failed to apply workflow update:', err);
        addAIMessage('error', 'Failed to save changes: ' + err.message);
    }
}

/**
 * Clear all messages from the chat
 */
function clearAIChat() {
    // Keep only the welcome message
    AI.messages.innerHTML = `
        <div class="ai-msg system">
            <div class="ai-msg-content">
                <strong>🧊 WebTarsus AI</strong><br>
                Chat cleared. How can I help?
            </div>
        </div>
    `;
}

// Initialize AI chat on load
document.addEventListener('DOMContentLoaded', () => {
    initAIChat();

    // Hash-based routing: if URL has #aiAgent, switch to AI tab
    const hash = window.location.hash.replace('#', '');
    if (hash && ['workflows', 'aiAgent', 'scrape', 'history', 'settings'].includes(hash)) {
        switchTab(hash);
    }
});
