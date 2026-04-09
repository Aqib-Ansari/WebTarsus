/**
 * WebTarsus Workflow Editor
 * 
 * This module handles the workflow editing functionality including:
 * - Loading and saving automations
 * - Loop configuration
 * - Variable/data management (manual entry or CSV import)
 * 
 * @author WebTarsus Team
 */

// ============================================
// STATE MANAGEMENT
// ============================================

const EditorState = {
    automationId: null,
    automation: null,
    originalAutomation: null,
    hasChanges: false
};

// ============================================
// DOM ELEMENTS
// ============================================

const DOM = {
    // Header
    workflowName: document.getElementById('workflowName'),
    backBtn: document.getElementById('backBtn'),
    saveBtn: document.getElementById('saveBtn'),

    // Steps
    stepsList: document.getElementById('stepsList'),
    stepCount: document.getElementById('stepCount'),
    insertStepBtn: document.getElementById('insertStepBtn'),

    // Loop Config
    loopEnabled: document.getElementById('loopEnabled'),
    loopConfig: document.getElementById('loopConfig'),
    loopStart: document.getElementById('loopStart'),
    loopEnd: document.getElementById('loopEnd'),
    loopCount: document.getElementById('loopCount'),
    countGroup: document.getElementById('countGroup'),

    // Data Source
    dataSection: document.getElementById('dataSection'),
    csvGroup: document.getElementById('csvGroup'),
    manualGroup: document.getElementById('manualGroup'),
    csvFile: document.getElementById('csvFile'),
    variableNames: document.getElementById('variableNames'),
    dataTableHead: document.getElementById('dataTableHead'),
    dataTableBody: document.getElementById('dataTableBody'),
    addRowBtn: document.getElementById('addRowBtn'),

    // Step Edit Modal
    stepEditModal: document.getElementById('stepEditModal'),
    editStepIndex: document.getElementById('editStepIndex'),
    stepTypeDisplay: document.getElementById('stepTypeDisplay'),
    stepValueInput: document.getElementById('stepValueInput'),
    stepSelectorInput: document.getElementById('stepSelectorInput'),
    waitBeforeSelect: document.getElementById('waitBeforeSelect'),
    waitTimeoutSelect: document.getElementById('waitTimeoutSelect'),
    stepCommentInput: document.getElementById('stepCommentInput'),
    valueGroup: document.getElementById('valueGroup'),
    selectorGroup: document.getElementById('selectorGroup'),
    modalClose: document.getElementById('modalClose'),
    modalCancelBtn: document.getElementById('modalCancelBtn'),
    modalSaveBtn: document.getElementById('modalSaveBtn')
};

// ============================================
// INITIALIZATION
// ============================================

document.addEventListener('DOMContentLoaded', () => {
    initializeEditor();
    setupEventListeners();
});

/**
 * Initialize the editor by loading the automation from URL params
 */
async function initializeEditor() {
    const urlParams = new URLSearchParams(window.location.search);
    EditorState.automationId = urlParams.get('id');

    if (!EditorState.automationId) {
        showError('No automation ID provided');
        return;
    }

    await loadAutomation();
}

/**
 * Load automation data from Chrome storage
 */
async function loadAutomation() {
    try {
        const result = await chrome.storage.local.get(['automations']);
        const automations = result.automations || [];

        const automation = automations.find(a => a.id === EditorState.automationId);

        if (!automation) {
            showError('Automation not found');
            return;
        }

        // Store original for comparison
        EditorState.originalAutomation = JSON.parse(JSON.stringify(automation));
        EditorState.automation = automation;

        // Initialize loop config if not exists
        if (!EditorState.automation.loop) {
            EditorState.automation.loop = {
                enabled: false,
                startStep: 1,
                endStep: automation.events.length,
                type: 'count',
                count: 1,
                dataSource: 'manual',
                columns: [],
                data: []
            };
        }

        renderEditor();

    } catch (error) {
        console.error('Failed to load automation:', error);
        showError('Failed to load automation');
    }
}

/**
 * Setup all event listeners
 */
function setupEventListeners() {
    // Header actions
    DOM.backBtn.addEventListener('click', handleBack);
    DOM.saveBtn.addEventListener('click', handleSave);

    // Loop toggle
    DOM.loopEnabled.addEventListener('change', handleLoopToggle);

    // Loop range inputs
    DOM.loopStart.addEventListener('change', handleLoopRangeChange);
    DOM.loopEnd.addEventListener('change', handleLoopRangeChange);
    DOM.loopCount.addEventListener('change', handleLoopCountChange);

    // Loop type radio buttons
    document.querySelectorAll('input[name="loopType"]').forEach(radio => {
        radio.addEventListener('change', handleLoopTypeChange);
    });

    // Data source radio buttons
    document.querySelectorAll('input[name="dataSource"]').forEach(radio => {
        radio.addEventListener('change', handleDataSourceChange);
    });

    // Variable names input
    DOM.variableNames.addEventListener('input', debounce(handleVariableNamesChange, 500));

    // CSV file upload
    DOM.csvFile.addEventListener('change', handleCSVUpload);

    // Add row button
    DOM.addRowBtn.addEventListener('click', handleAddRow);

    // Insert step button
    DOM.insertStepBtn.addEventListener('click', handleInsertStep);

    // Step Edit Modal
    DOM.modalClose.addEventListener('click', closeStepModal);
    DOM.modalCancelBtn.addEventListener('click', closeStepModal);
    DOM.modalSaveBtn.addEventListener('click', saveStepChanges);
    DOM.stepEditModal.addEventListener('click', (e) => {
        if (e.target === DOM.stepEditModal) closeStepModal();
    });
}

// ============================================
// RENDERING
// ============================================

/**
 * Render the entire editor UI
 */
function renderEditor() {
    const { automation } = EditorState;

    // Update header
    DOM.workflowName.textContent = automation.name;
    document.title = `Edit: ${automation.name} - WebTarsus`;

    // Render steps
    renderSteps();

    // Render loop config
    renderLoopConfig();

    // Render data table
    renderDataTable();
}

/**
 * Render the steps list
 */
function renderSteps() {
    const { automation } = EditorState;
    const events = automation.events || [];
    const loop = automation.loop || {};

    DOM.stepCount.textContent = `${events.length} steps`;

    if (events.length === 0) {
        DOM.stepsList.innerHTML = `
            <div class="empty-state">
                <p>No steps in this workflow</p>
            </div>
        `;
        return;
    }

    DOM.stepsList.innerHTML = events.map((event, index) => {
        const stepNum = index + 1;
        const isInLoop = loop.enabled && stepNum >= loop.startStep && stepNum <= loop.endStep;
        const typeIcon = getEventIcon(event.type);
        const selector = event.selector || event.url || 'N/A';
        const hasVariable = containsVariable(event.value) || containsVariable(event.url);
        const hasWait = event.waitBefore && event.waitBefore > 0;
        const hasComment = event.comment && event.comment.length > 0;
        const isFirst = index === 0;
        const isLast = index === events.length - 1;

        return `
            <div class="step-item draggable ${isInLoop ? 'in-loop' : ''}" data-index="${index}" draggable="true">
                <div class="step-number">${stepNum}</div>
                <div class="step-icon">${typeIcon}</div>
                <div class="step-content">
                    <div class="step-type">${event.type}${event.key ? ` (${event.key})` : ''}</div>
                    <div class="step-selector" title="${escapeHtml(selector)}">${escapeHtml(truncate(selector, 60))}</div>
                    ${event.value ? `
                        <div class="step-value">
                            Value: <code>${escapeHtml(truncate(event.value, 40))}</code>
                            ${hasVariable ? ' 📎' : ''}
                        </div>
                    ` : ''}
                    ${hasWait ? `<div class="step-wait">⏱️ Wait: ${event.waitBefore}ms</div>` : ''}
                    ${hasComment ? `<div class="step-comment">💬 ${escapeHtml(truncate(event.comment, 30))}</div>` : ''}
                </div>
                <div class="step-actions">
                    <button class="step-btn move-up" title="Move Up" onclick="moveStep(${index}, -1)" ${isFirst ? 'disabled' : ''}>⬆️</button>
                    <button class="step-btn move-down" title="Move Down" onclick="moveStep(${index}, 1)" ${isLast ? 'disabled' : ''}>⬇️</button>
                    <button class="step-btn edit" title="Edit Step" onclick="editStep(${index})">✏️</button>
                    <button class="step-btn delete" title="Delete Step" onclick="deleteStep(${index})">🗑️</button>
                </div>
            </div>
        `;
    }).join('');
}

/**
 * Render loop configuration UI
 */
function renderLoopConfig() {
    const loop = EditorState.automation.loop || {};

    // Set toggle state
    DOM.loopEnabled.checked = loop.enabled;
    DOM.loopConfig.style.display = loop.enabled ? 'flex' : 'none';
    DOM.dataSection.style.display = loop.enabled && loop.type === 'list' ? 'block' : 'none';

    // Set range values
    DOM.loopStart.value = loop.startStep || 1;
    DOM.loopStart.max = EditorState.automation.events.length;
    DOM.loopEnd.value = loop.endStep || EditorState.automation.events.length;
    DOM.loopEnd.max = EditorState.automation.events.length;

    // Set loop type
    document.querySelector(`input[name="loopType"][value="${loop.type || 'count'}"]`).checked = true;
    DOM.countGroup.style.display = loop.type === 'count' ? 'block' : 'none';
    DOM.loopCount.value = loop.count || 1;

    // Set data source
    if (loop.dataSource) {
        document.querySelector(`input[name="dataSource"][value="${loop.dataSource}"]`).checked = true;
    }
    DOM.csvGroup.classList.toggle('hidden', loop.dataSource !== 'csv');
    DOM.manualGroup.classList.toggle('hidden', loop.dataSource === 'csv');

    // Set variable names
    DOM.variableNames.value = (loop.columns || []).join(', ');
}

/**
 * Render the data table
 */
function renderDataTable() {
    const loop = EditorState.automation.loop || {};
    const columns = loop.columns || [];
    const data = loop.data || [];

    // Render header
    if (columns.length === 0) {
        DOM.dataTableHead.innerHTML = '<tr><th>No variables defined</th></tr>';
        DOM.dataTableBody.innerHTML = '';
        return;
    }

    DOM.dataTableHead.innerHTML = `
        <tr>
            <th>#</th>
            ${columns.map(col => `<th>${escapeHtml(col)}</th>`).join('')}
            <th class="row-actions"></th>
        </tr>
    `;

    // Render rows
    if (data.length === 0) {
        DOM.dataTableBody.innerHTML = `
            <tr>
                <td colspan="${columns.length + 2}" style="text-align: center; color: var(--text-muted);">
                    No data rows. Click "Add Row" to start.
                </td>
            </tr>
        `;
        return;
    }

    DOM.dataTableBody.innerHTML = data.map((row, rowIndex) => `
        <tr data-row="${rowIndex}">
            <td>${rowIndex + 1}</td>
            ${columns.map(col => `
                <td>
                    <input type="text" 
                           value="${escapeHtml(row[col] || '')}" 
                           data-row="${rowIndex}" 
                           data-col="${col}"
                           onchange="handleDataCellChange(this)">
                </td>
            `).join('')}
            <td class="row-actions">
                <button class="delete-row" onclick="deleteDataRow(${rowIndex})" title="Delete Row">×</button>
            </td>
        </tr>
    `).join('');
}

// ============================================
// EVENT HANDLERS
// ============================================

/**
 * Handle back button click
 */
function handleBack() {
    if (EditorState.hasChanges) {
        if (!confirm('You have unsaved changes. Are you sure you want to leave?')) {
            return;
        }
    }
    window.close();
}

/**
 * Handle save button click
 */
async function handleSave() {
    try {
        const result = await chrome.storage.local.get(['automations']);
        const automations = result.automations || [];

        const index = automations.findIndex(a => a.id === EditorState.automationId);
        if (index === -1) {
            showError('Automation not found in storage');
            return;
        }

        automations[index] = EditorState.automation;
        await chrome.storage.local.set({ automations });

        EditorState.hasChanges = false;
        EditorState.originalAutomation = JSON.parse(JSON.stringify(EditorState.automation));

        showSuccess('Changes saved successfully!');

    } catch (error) {
        console.error('Save failed:', error);
        showError('Failed to save changes');
    }
}

/**
 * Handle loop enable/disable toggle
 */
function handleLoopToggle(e) {
    EditorState.automation.loop.enabled = e.target.checked;
    markChanged();
    renderLoopConfig();
    renderSteps();
}

/**
 * Handle loop range changes
 */
function handleLoopRangeChange() {
    const start = parseInt(DOM.loopStart.value) || 1;
    const end = parseInt(DOM.loopEnd.value) || 1;

    EditorState.automation.loop.startStep = Math.max(1, Math.min(start, EditorState.automation.events.length));
    EditorState.automation.loop.endStep = Math.max(start, Math.min(end, EditorState.automation.events.length));

    markChanged();
    renderSteps();
}

/**
 * Handle loop count change
 */
function handleLoopCountChange() {
    EditorState.automation.loop.count = Math.max(1, parseInt(DOM.loopCount.value) || 1);
    markChanged();
}

/**
 * Handle loop type change (count vs list)
 */
function handleLoopTypeChange(e) {
    EditorState.automation.loop.type = e.target.value;
    markChanged();

    DOM.countGroup.style.display = e.target.value === 'count' ? 'block' : 'none';
    DOM.dataSection.style.display = e.target.value === 'list' ? 'block' : 'none';
}

/**
 * Handle data source change (manual vs CSV)
 */
function handleDataSourceChange(e) {
    EditorState.automation.loop.dataSource = e.target.value;
    markChanged();

    DOM.csvGroup.classList.toggle('hidden', e.target.value !== 'csv');
    DOM.manualGroup.classList.toggle('hidden', e.target.value === 'csv');
}

/**
 * Handle variable names input change
 */
function handleVariableNamesChange() {
    const input = DOM.variableNames.value;
    const columns = input.split(',').map(s => s.trim()).filter(s => s.length > 0);

    EditorState.automation.loop.columns = columns;

    // Initialize data rows with new columns
    const data = EditorState.automation.loop.data || [];
    EditorState.automation.loop.data = data.map(row => {
        const newRow = {};
        columns.forEach(col => {
            newRow[col] = row[col] || '';
        });
        return newRow;
    });

    markChanged();
    renderDataTable();
}

/**
 * Handle CSV file upload
 */
function handleCSVUpload(e) {
    const file = e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
        try {
            const csvData = parseCSV(event.target.result);

            if (csvData.length === 0) {
                showError('CSV file is empty');
                return;
            }

            // First row is headers (column names)
            const columns = csvData[0];
            const data = csvData.slice(1).map(row => {
                const obj = {};
                columns.forEach((col, i) => {
                    obj[col] = row[i] || '';
                });
                return obj;
            });

            EditorState.automation.loop.columns = columns;
            EditorState.automation.loop.data = data;

            // Update variable names input
            DOM.variableNames.value = columns.join(', ');

            markChanged();
            renderDataTable();
            showSuccess(`Imported ${data.length} rows with ${columns.length} columns`);

        } catch (error) {
            console.error('CSV parse error:', error);
            showError('Failed to parse CSV file');
        }
    };
    reader.readAsText(file);
}

/**
 * Handle add data row
 */
function handleAddRow() {
    const columns = EditorState.automation.loop.columns || [];

    if (columns.length === 0) {
        showError('Please define variables first');
        return;
    }

    const newRow = {};
    columns.forEach(col => {
        newRow[col] = '';
    });

    EditorState.automation.loop.data.push(newRow);
    markChanged();
    renderDataTable();
}

/**
 * Handle data cell change (global function for inline event)
 */
window.handleDataCellChange = function (input) {
    const rowIndex = parseInt(input.dataset.row);
    const colName = input.dataset.col;

    if (EditorState.automation.loop.data[rowIndex]) {
        EditorState.automation.loop.data[rowIndex][colName] = input.value;
        markChanged();
    }
};

/**
 * Delete a data row (global function for inline event)
 */
window.deleteDataRow = function (rowIndex) {
    EditorState.automation.loop.data.splice(rowIndex, 1);
    markChanged();
    renderDataTable();
};

/**
 * Edit a step - Opens modal with wait time dropdown (0-120 seconds)
 */
window.editStep = function (index) {
    const event = EditorState.automation.events[index];

    // Store index
    DOM.editStepIndex.value = index;

    // Set step type display
    DOM.stepTypeDisplay.textContent = event.type + (event.key ? ` (${event.key})` : '');

    // Show/hide fields based on step type
    const showValue = event.type === 'change' || event.type === 'navigate';
    DOM.valueGroup.style.display = showValue ? 'block' : 'none';
    DOM.selectorGroup.style.display = event.type !== 'navigate' ? 'block' : 'none';

    // Populate fields
    DOM.stepValueInput.value = event.value || event.url || '';
    DOM.stepSelectorInput.value = event.selector || '';
    DOM.stepCommentInput.value = event.comment || '';

    // Set wait before dropdown
    const waitBefore = event.waitBefore || 0;
    const waitBeforeOptions = DOM.waitBeforeSelect.options;
    let foundWaitBefore = false;
    for (let i = 0; i < waitBeforeOptions.length; i++) {
        if (parseInt(waitBeforeOptions[i].value) === waitBefore) {
            DOM.waitBeforeSelect.selectedIndex = i;
            foundWaitBefore = true;
            break;
        }
    }
    if (!foundWaitBefore) DOM.waitBeforeSelect.selectedIndex = 0;

    // Set timeout dropdown
    const waitTimeout = event.waitTimeout || 10000;
    const timeoutOptions = DOM.waitTimeoutSelect.options;
    for (let i = 0; i < timeoutOptions.length; i++) {
        if (parseInt(timeoutOptions[i].value) === waitTimeout) {
            DOM.waitTimeoutSelect.selectedIndex = i;
            break;
        }
    }

    // Show modal
    DOM.stepEditModal.classList.remove('hidden');
};

/**
 * Close the step edit modal
 */
function closeStepModal() {
    DOM.stepEditModal.classList.add('hidden');
}

/**
 * Save changes from the step edit modal
 */
function saveStepChanges() {
    const index = parseInt(DOM.editStepIndex.value);
    const event = EditorState.automation.events[index];

    // Update value based on step type
    if (event.type === 'change') {
        event.value = DOM.stepValueInput.value;
    } else if (event.type === 'navigate') {
        event.url = DOM.stepValueInput.value;
        event.value = DOM.stepValueInput.value;
    }

    // Update selector
    if (event.type !== 'navigate') {
        event.selector = DOM.stepSelectorInput.value;
    }

    // Update wait times
    event.waitBefore = parseInt(DOM.waitBeforeSelect.value) || 0;
    event.waitTimeout = parseInt(DOM.waitTimeoutSelect.value) || 10000;

    // Update comment
    event.comment = DOM.stepCommentInput.value;

    // Close modal and refresh
    closeStepModal();
    markChanged();
    renderSteps();
}

/**
 * Delete a step
 */
window.deleteStep = function (index) {
    if (!confirm('Are you sure you want to delete this step?')) return;

    EditorState.automation.events.splice(index, 1);

    // Adjust loop range if needed
    const loop = EditorState.automation.loop;
    if (loop.endStep > EditorState.automation.events.length) {
        loop.endStep = EditorState.automation.events.length;
    }
    if (loop.startStep > EditorState.automation.events.length) {
        loop.startStep = Math.max(1, EditorState.automation.events.length);
    }

    markChanged();
    renderSteps();
    renderLoopConfig();
};

/**
 * Move a step up or down
 */
window.moveStep = function (index, direction) {
    const events = EditorState.automation.events;
    const newIndex = index + direction;

    // Bounds check
    if (newIndex < 0 || newIndex >= events.length) return;

    // Swap elements
    [events[index], events[newIndex]] = [events[newIndex], events[index]];

    markChanged();
    renderSteps();
};

/**
 * Insert a new step manually
 */
function handleInsertStep() {
    const stepType = prompt('Enter step type:\n1. click\n2. change (input)\n3. navigate\n4. keypress\n\nEnter number or type name:', 'click');

    if (!stepType) return;

    // Normalize step type
    let type = stepType.toLowerCase().trim();
    if (type === '1') type = 'click';
    if (type === '2') type = 'change';
    if (type === '3') type = 'navigate';
    if (type === '4') type = 'keypress';

    if (!['click', 'change', 'navigate', 'keypress'].includes(type)) {
        alert('Invalid step type. Please use: click, change, navigate, or keypress');
        return;
    }

    const newStep = {
        type: type,
        timestamp: Date.now(),
        url: window.location.href
    };

    if (type === 'click') {
        const selector = prompt('Enter CSS selector for element to click:', '');
        if (!selector) return;
        newStep.selector = selector;
    } else if (type === 'change') {
        const selector = prompt('Enter CSS selector for input element:', '');
        if (!selector) return;
        const value = prompt('Enter value to input (use {{variable}} for variables):', '');
        newStep.selector = selector;
        newStep.value = value || '';
    } else if (type === 'navigate') {
        const url = prompt('Enter URL to navigate to:', 'https://');
        if (!url) return;
        newStep.url = url;
    } else if (type === 'keypress') {
        const selector = prompt('Enter CSS selector for element:', '');
        if (!selector) return;
        const key = prompt('Enter key to press (Enter, Tab, Escape, etc.):', 'Enter');
        newStep.selector = selector;
        newStep.key = key || 'Enter';
    }

    // Add wait time option
    const waitStr = prompt('Wait before action (ms, 0 = no wait):', '0');
    newStep.waitBefore = parseInt(waitStr) || 0;

    // Add comment option
    const comment = prompt('Optional comment/note for this step:', '');
    if (comment) newStep.comment = comment;

    EditorState.automation.events.push(newStep);

    // Update loop end if needed
    if (EditorState.automation.loop && EditorState.automation.loop.endStep < EditorState.automation.events.length) {
        EditorState.automation.loop.endStep = EditorState.automation.events.length;
    }

    markChanged();
    renderSteps();
    renderLoopConfig();
}

// ============================================
// UTILITY FUNCTIONS
// ============================================

/**
 * Mark state as changed
 */
function markChanged() {
    EditorState.hasChanges = true;
}

/**
 * Parse CSV string into 2D array
 */
function parseCSV(text) {
    const lines = text.split(/\r?\n/).filter(line => line.trim());
    return lines.map(line => {
        const result = [];
        let current = '';
        let inQuotes = false;

        for (let i = 0; i < line.length; i++) {
            const char = line[i];

            if (char === '"') {
                inQuotes = !inQuotes;
            } else if (char === ',' && !inQuotes) {
                result.push(current.trim());
                current = '';
            } else {
                current += char;
            }
        }
        result.push(current.trim());
        return result;
    });
}

/**
 * Get icon for event type
 */
function getEventIcon(type) {
    const icons = {
        'click': '🖱️',
        'change': '✏️',
        'navigate': '🌐',
        'blur': '📤',
        'keypress': '⌨️'
    };
    return icons[type] || '⚡';
}

/**
 * Check if string contains a variable placeholder
 */
function containsVariable(str) {
    if (!str) return false;
    return /\{\{.+?\}\}/.test(str);
}

/**
 * Truncate string with ellipsis
 */
function truncate(str, maxLen) {
    if (!str) return '';
    return str.length > maxLen ? str.substring(0, maxLen) + '...' : str;
}

/**
 * Escape HTML special characters
 */
function escapeHtml(str) {
    if (!str) return '';
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
}

/**
 * Debounce function
 */
function debounce(func, wait) {
    let timeout;
    return function executedFunction(...args) {
        const later = () => {
            clearTimeout(timeout);
            func(...args);
        };
        clearTimeout(timeout);
        timeout = setTimeout(later, wait);
    };
}

/**
 * Show error notification
 */
function showError(message) {
    alert('Error: ' + message);
}

/**
 * Show success notification
 */
function showSuccess(message) {
    // Could be replaced with a toast notification
    console.log('Success:', message);

    // Visual feedback on save button
    const originalText = DOM.saveBtn.textContent;
    DOM.saveBtn.textContent = '✓ Saved!';
    DOM.saveBtn.style.background = '#10b981';

    setTimeout(() => {
        DOM.saveBtn.textContent = originalText;
        DOM.saveBtn.style.background = '';
    }, 2000);
}
