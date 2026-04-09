// popup.js

document.addEventListener('DOMContentLoaded', () => {
    const startBtn = document.getElementById('startBtn');
    const stopBtn = document.getElementById('stopBtn');
    const stopPlaybackBtn = document.getElementById('stopPlaybackBtn');
    const statusBadge = document.getElementById('statusBadge');
    const automationList = document.getElementById('automationList');
    const importBtn = document.getElementById('importBtn');
    const exportAllBtn = document.getElementById('exportAllBtn');
    const importFile = document.getElementById('importFile');
    const openDashboardBtn = document.getElementById('openDashboardBtn');

    // Open Dashboard button
    openDashboardBtn.addEventListener('click', () => {
        chrome.tabs.create({ url: chrome.runtime.getURL('dashboard.html') });
    });

    // Open AI Chat button — opens dashboard directly on AI Agent tab
    const openAIChatBtn = document.getElementById('openAIChatBtn');
    if (openAIChatBtn) {
        openAIChatBtn.addEventListener('click', () => {
            chrome.tabs.create({ url: chrome.runtime.getURL('dashboard.html#aiAgent') });
        });
    }

    // Check current state on load
    chrome.runtime.sendMessage({ action: 'getRecordingState' }, (response) => {
        updateUI(response.isRecording, false);
    });

    startBtn.addEventListener('click', () => {
        chrome.runtime.sendMessage({ action: 'startRecording' }, () => {
            updateUI(true);
            window.close(); // Optional: close popup on start
        });
    });

    stopBtn.addEventListener('click', () => {
        chrome.runtime.sendMessage({ action: 'stopRecording' }, (response) => {
            updateUI(false);
            if (response && response.events && response.events.length > 0) {
                saveAutomation(response.events, response.startUrl);
            } else {
                alert('No events recorded.');
            }
        });
    });

    stopPlaybackBtn.addEventListener('click', () => {
        chrome.runtime.sendMessage({ action: 'stopPlayback' }, () => {
            updateUI(false, false);
        });
    });

    function updateUI(isRecording, isPlaying) {
        if (isRecording) {
            startBtn.classList.add('hidden');
            stopBtn.classList.remove('hidden');
            stopPlaybackBtn.classList.add('hidden');
            statusBadge.textContent = 'Recording...';
            statusBadge.classList.add('recording');
        } else if (isPlaying) {
            startBtn.classList.add('hidden');
            stopBtn.classList.add('hidden');
            stopPlaybackBtn.classList.remove('hidden');
            statusBadge.textContent = 'Playing...';
            statusBadge.classList.add('recording');
        } else {
            startBtn.classList.remove('hidden');
            stopBtn.classList.add('hidden');
            stopPlaybackBtn.classList.add('hidden');
            statusBadge.textContent = 'Ready';
            statusBadge.classList.remove('recording');
        }
    }

    async function saveAutomation(events, startUrl) {
        const name = prompt('Enter a name for this automation:', 'My Automation ' + new Date().toLocaleString());
        if (!name) return;

        const automation = {
            id: Date.now().toString(),
            name,
            events,
            startUrl, // Cleanly saved
            date: new Date().toLocaleDateString()
        };

        const result = await chrome.storage.local.get(['automations']);
        const automations = result.automations || [];
        automations.push(automation);

        await chrome.storage.local.set({ automations });
        loadAutomations();
    }

    async function loadAutomations() {
        const result = await chrome.storage.local.get(['automations']);
        const automations = result.automations || [];

        automationList.innerHTML = '';

        if (automations.length === 0) {
            automationList.innerHTML = `
                <div class="empty-state">
                    <p>No automations recorded yet.</p>
                </div>`;
            return;
        }

        automations.forEach(auto => {
            const card = document.createElement('div');
            card.className = 'automation-card';

            // Generate steps HTML
            const stepsHtml = auto.events.map((event, index) => {
                const typeIcon = event.type === 'click' ? '🖱️' :
                    event.type === 'change' ? '✏️' :
                        event.type === 'navigate' ? '🌐' :
                            event.type === 'keypress' ? '⌨️' : '⚡';
                const selector = event.selector || event.url || 'N/A';
                const truncatedSelector = selector.length > 50 ? selector.substring(0, 50) + '...' : selector;
                const value = event.value ? ` → "${event.value.substring(0, 20)}${event.value.length > 20 ? '...' : ''}"` :
                    event.key ? ` → Key: ${event.key}` : '';

                return `
                    <div class="step-item" title="${selector}">
                        <span class="step-num">${index + 1}</span>
                        <span class="step-icon">${typeIcon}</span>
                        <span class="step-type">${event.type}</span>
                        <span class="step-selector">${truncatedSelector}${value}</span>
                    </div>
                `;
            }).join('');

            card.innerHTML = `
                <div class="card-header">
                    <div class="card-info">
                        <h3>${auto.name}</h3>
                        <div class="meta">${auto.events.length} steps • ${auto.date}</div>
                    </div>
                    <div class="card-actions">
                        <button class="icon-btn expand" title="View Steps">📋</button>
                        <button class="icon-btn edit" title="Edit Workflow">⚙️</button>
                        <button class="icon-btn duplicate" title="Duplicate">📄</button>
                        <button class="icon-btn export" title="Export">📤</button>
                        <button class="icon-btn play" title="Play">▶</button>
                        <button class="icon-btn delete" title="Delete">🗑</button>
                    </div>
                </div>
                <div class="steps-container hidden">
                    ${stepsHtml}
                </div>
            `;

            // Expand/Collapse button
            card.querySelector('.expand').addEventListener('click', (e) => {
                const stepsContainer = card.querySelector('.steps-container');
                const isHidden = stepsContainer.classList.contains('hidden');
                stepsContainer.classList.toggle('hidden');
                e.target.textContent = isHidden ? '📖' : '📋';
            });

            // Edit button - opens editor in new tab
            card.querySelector('.edit').addEventListener('click', () => {
                chrome.tabs.create({
                    url: chrome.runtime.getURL(`editor.html?id=${auto.id}`)
                });
            });

            // Duplicate button
            card.querySelector('.duplicate').addEventListener('click', () => {
                duplicateAutomation(auto);
            });

            // Export button
            card.querySelector('.export').addEventListener('click', () => {
                exportSingleAutomation(auto);
            });

            // Play button
            card.querySelector('.play').addEventListener('click', () => {
                playAutomation(auto);
            });

            // Delete button
            card.querySelector('.delete').addEventListener('click', async () => {
                if (confirm('Delete this automation?')) {
                    const newAutomations = automations.filter(a => a.id !== auto.id);
                    await chrome.storage.local.set({ automations: newAutomations });
                    loadAutomations();
                }
            });

            automationList.appendChild(card);
        });
    }

    function playAutomation(automation) {
        // Update UI to show playback state
        updateUI(false, true);

        // Send to background script (Controller)
        chrome.runtime.sendMessage({
            action: 'playAutomation',
            automation: automation // Send full object so player knows startUrl
        }, (response) => {
            if (response && (response.status === 'playback_started' || response.status === 'navigating')) {
                // Don't close popup anymore so user can see stop button
                // window.close();
            }
        });
    }

    // --- Export/Import Functionality ---

    // Export All Automations
    exportAllBtn.addEventListener('click', async () => {
        const result = await chrome.storage.local.get(['automations']);
        const automations = result.automations || [];

        if (automations.length === 0) {
            alert('No automations to export.');
            return;
        }

        const exportData = {
            version: '1.0',
            exportDate: new Date().toISOString(),
            automations: automations
        };

        const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);

        const a = document.createElement('a');
        a.href = url;
        a.download = `WebTarsus-export-${new Date().toISOString().slice(0, 10)}.json`;
        a.click();

        URL.revokeObjectURL(url);
    });

    // Import Automations
    importBtn.addEventListener('click', () => {
        importFile.click();
    });

    importFile.addEventListener('change', async (e) => {
        const file = e.target.files[0];
        if (!file) return;

        const reader = new FileReader();
        reader.onload = async (event) => {
            try {
                const importData = JSON.parse(event.target.result);

                // Validate structure
                if (!importData.automations || !Array.isArray(importData.automations)) {
                    throw new Error('Invalid file format');
                }

                const result = await chrome.storage.local.get(['automations']);
                const existingAutomations = result.automations || [];

                // Generate new IDs to avoid conflicts
                const newAutomations = importData.automations.map(auto => ({
                    ...auto,
                    id: Date.now().toString() + Math.random().toString(36).substr(2, 9),
                    name: auto.name + ' (Imported)',
                    date: new Date().toLocaleDateString()
                }));

                const mergedAutomations = [...existingAutomations, ...newAutomations];
                await chrome.storage.local.set({ automations: mergedAutomations });

                alert(`Successfully imported ${newAutomations.length} automation(s)!`);
                loadAutomations();

            } catch (error) {
                console.error('Import failed:', error);
                alert('Failed to import file. Please ensure it is a valid WebTarsus export.');
            }
        };
        reader.readAsText(file);

        // Reset file input
        e.target.value = '';
    });

    // Export single automation
    function exportSingleAutomation(automation) {
        const exportData = {
            version: '1.0',
            exportDate: new Date().toISOString(),
            automations: [automation]
        };

        const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);

        const a = document.createElement('a');
        a.href = url;
        a.download = `WebTarsus-${automation.name.replace(/[^a-z0-9]/gi, '_')}.json`;
        a.click();

        URL.revokeObjectURL(url);
    }

    // Duplicate automation
    async function duplicateAutomation(automation) {
        const result = await chrome.storage.local.get(['automations']);
        const automations = result.automations || [];

        const duplicated = {
            ...JSON.parse(JSON.stringify(automation)),
            id: Date.now().toString(),
            name: automation.name + ' (Copy)',
            date: new Date().toLocaleDateString()
        };

        automations.push(duplicated);
        await chrome.storage.local.set({ automations });
        loadAutomations();
    }

    // ============================================
    // SCRAPE PANEL FUNCTIONALITY
    // ============================================

    const toggleScrapePanel = document.getElementById('toggleScrapePanel');
    const scrapePanel = document.getElementById('scrapePanel');
    const collectionSelect = document.getElementById('collectionSelect');
    const newCollectionBtn = document.getElementById('newCollectionBtn');
    const deleteCollectionBtn = document.getElementById('deleteCollectionBtn');
    const scrapePreview = document.getElementById('scrapePreview');
    const exportTxt = document.getElementById('exportTxt');
    const exportCsv = document.getElementById('exportCsv');
    const exportJson = document.getElementById('exportJson');
    const clearScrapeBtn = document.getElementById('clearScrapeBtn');

    // Toggle scrape panel visibility
    toggleScrapePanel.addEventListener('click', () => {
        const isHidden = scrapePanel.classList.contains('hidden');
        scrapePanel.classList.toggle('hidden');
        toggleScrapePanel.textContent = isHidden ? 'Hide' : 'Show';
        if (isHidden) loadCollections();
    });

    // Load collections from storage
    async function loadCollections() {
        chrome.runtime.sendMessage({ action: 'getCollections' }, (response) => {
            const collections = response.collections || {};
            const active = response.active;

            collectionSelect.innerHTML = '';

            const names = Object.keys(collections);
            if (names.length === 0) {
                collectionSelect.innerHTML = '<option value="">No collections</option>';
                updateExportButtons(false);
                scrapePreview.innerHTML = '<p class="empty-state">No data scraped yet</p>';
                return;
            }

            names.forEach(name => {
                const option = document.createElement('option');
                option.value = name;
                option.textContent = `${name} (${collections[name].rows.length} rows)`;
                if (name === active) option.selected = true;
                collectionSelect.appendChild(option);
            });

            // Render preview for active collection
            renderPreview(collections[active || names[0]]);
            updateExportButtons(true);
        });
    }

    // Render preview table
    function renderPreview(collection) {
        if (!collection || collection.rows.length === 0) {
            scrapePreview.innerHTML = '<p class="empty-state">No data in this collection</p>';
            updateExportButtons(false);
            return;
        }

        const columns = collection.columns.filter(c => !c.startsWith('_'));
        if (columns.length === 0) {
            scrapePreview.innerHTML = '<p class="empty-state">No columns defined</p>';
            return;
        }

        let html = '<table><thead><tr>';
        columns.forEach(col => {
            html += `<th>${col}</th>`;
        });
        html += '</tr></thead><tbody>';

        collection.rows.slice(0, 10).forEach(row => {
            html += '<tr>';
            columns.forEach(col => {
                const val = row[col] || '';
                const display = val.length > 30 ? val.substring(0, 30) + '...' : val;
                html += `<td title="${val}">${display}</td>`;
            });
            html += '</tr>';
        });

        if (collection.rows.length > 10) {
            html += `<tr><td colspan="${columns.length}" style="text-align:center;color:var(--text-muted)">... and ${collection.rows.length - 10} more rows</td></tr>`;
        }

        html += '</tbody></table>';
        scrapePreview.innerHTML = html;
        updateExportButtons(true);
    }

    function updateExportButtons(enabled) {
        exportTxt.disabled = !enabled;
        exportCsv.disabled = !enabled;
        exportJson.disabled = !enabled;
        clearScrapeBtn.disabled = !enabled;
    }

    // Collection selector change
    collectionSelect.addEventListener('change', () => {
        const name = collectionSelect.value;
        if (name) {
            chrome.runtime.sendMessage({ action: 'setActiveCollection', name }, () => {
                loadCollections();
            });
        }
    });

    // New collection
    newCollectionBtn.addEventListener('click', () => {
        const name = prompt('Enter collection name:');
        if (name && name.trim()) {
            chrome.runtime.sendMessage({ action: 'createCollection', name: name.trim() }, (response) => {
                if (response.success) {
                    loadCollections();
                } else {
                    alert(response.error || 'Failed to create collection');
                }
            });
        }
    });

    // Delete collection
    deleteCollectionBtn.addEventListener('click', () => {
        const name = collectionSelect.value;
        if (name && confirm(`Delete collection "${name}"?`)) {
            chrome.runtime.sendMessage({ action: 'deleteCollection', name }, () => {
                loadCollections();
            });
        }
    });

    // Clear collection data
    clearScrapeBtn.addEventListener('click', () => {
        if (confirm('Clear all data from this collection?')) {
            chrome.runtime.sendMessage({ action: 'clearCollection' }, () => {
                loadCollections();
            });
        }
    });

    // Export handlers
    exportTxt.addEventListener('click', () => exportCollection('txt'));
    exportCsv.addEventListener('click', () => exportCollection('csv'));
    exportJson.addEventListener('click', () => exportCollection('json'));

    function exportCollection(format) {
        const name = collectionSelect.value;
        if (!name) return;

        chrome.runtime.sendMessage({
            action: 'exportCollection',
            name,
            format
        }, (result) => {
            if (result && result.content) {
                downloadFile(
                    result.content,
                    `${name.replace(/[^a-z0-9]/gi, '_')}.${result.extension}`,
                    result.mimeType
                );
            }
        });
    }

    function downloadFile(content, filename, mimeType) {
        const blob = new Blob([content], { type: mimeType });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        a.click();
        URL.revokeObjectURL(url);
    }

    // Initial load
    loadAutomations();
});
