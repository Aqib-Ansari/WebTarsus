import { Recorder } from './recorder.js';
import { Player } from './player.js';
import { Scraper } from './scraper.js';

// Instantiate singletons
const recorder = new Recorder();
const player = new Player();
const scraper = new Scraper();

// --- Initialization ---

chrome.runtime.onInstalled.addListener(() => {
    chrome.storage.local.set({
        isRecording: false,
        isPlaying: false,
        currentEvents: [],
        playbackQueue: [],
        playbackIndex: 0,
        scrapeCollections: {},
        activeCollection: null
    });

    // Create context menus for scraping
    createContextMenus();
});

// Create context menu items
function createContextMenus() {
    // Remove existing menus first
    chrome.contextMenus.removeAll(() => {
        // Parent menu
        chrome.contextMenus.create({
            id: 'WebTarsus-parent',
            title: '🧊 WebTarsus Scrape',
            contexts: ['all']
        });

        // Scrape options
        chrome.contextMenus.create({
            id: 'scrape-text',
            parentId: 'WebTarsus-parent',
            title: '📝 Scrape Text',
            contexts: ['all']
        });

        chrome.contextMenus.create({
            id: 'scrape-href',
            parentId: 'WebTarsus-parent',
            title: '🔗 Scrape Link (href)',
            contexts: ['link']
        });

        chrome.contextMenus.create({
            id: 'scrape-src',
            parentId: 'WebTarsus-parent',
            title: '🖼️ Scrape Image (src)',
            contexts: ['image']
        });

        chrome.contextMenus.create({
            id: 'scrape-html',
            parentId: 'WebTarsus-parent',
            title: '🏷️ Scrape HTML',
            contexts: ['all']
        });

        chrome.contextMenus.create({
            id: 'scrape-attributes',
            parentId: 'WebTarsus-parent',
            title: '📋 Scrape All Attributes',
            contexts: ['all']
        });

        chrome.contextMenus.create({
            id: 'separator-1',
            parentId: 'WebTarsus-parent',
            type: 'separator',
            contexts: ['all']
        });

        chrome.contextMenus.create({
            id: 'complete-row',
            parentId: 'WebTarsus-parent',
            title: '✅ Complete Row (Next Item)',
            contexts: ['all']
        });
    });
}

// Handle context menu clicks
chrome.contextMenus.onClicked.addListener(async (info, tab) => {
    // Check if recording
    const data = await chrome.storage.local.get(['isRecording']);
    if (!data.isRecording) {
        // Show notification that scraping only works during recording
        return;
    }

    if (info.menuItemId === 'complete-row') {
        await scraper.completeRow();
        return;
    }

    // Get the scrape type from menu item id
    const scrapeType = info.menuItemId.replace('scrape-', '');

    // Send message to content script to scrape the clicked element
    chrome.tabs.sendMessage(tab.id, {
        action: 'scrapeElement',
        type: scrapeType,
        linkUrl: info.linkUrl,
        srcUrl: info.srcUrl
    });
});

// --- Message Handling ---

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    // We must return true if we want to sendResponse asynchronously
    handleMessage(request, sender, sendResponse);
    return true;
});

async function handleMessage(request, sender, sendResponse) {
    try {
        if (request.action === 'startRecording') {
            // Get current active tab URL
            const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
            const result = await recorder.start(tab ? tab.url : null);

            notifyActiveTab('startRecording');
            sendResponse(result);

        } else if (request.action === 'stopRecording') {
            const result = await recorder.stop();
            notifyActiveTab('stopRecording');
            sendResponse(result);

        } else if (request.action === 'recordEvent') {
            recorder.addEvent(request.event);
            sendResponse({ status: 'recorded' });

        } else if (request.action === 'playAutomation') {
            const result = await player.play(request.automation);
            sendResponse(result);

        } else if (request.action === 'stepComplete') {
            await player.stepComplete();
            sendResponse({ status: 'acknowledged' });

        } else if (request.action === 'stopPlayback') {
            await player.stop();
            notifyActiveTab('playbackFinished');
            sendResponse({ status: 'stopped' });

        } else if (request.action === 'getRecordingState') {
            const data = await chrome.storage.local.get(['isRecording']);
            sendResponse({ isRecording: data.isRecording || false });

            // --- Scraper Actions ---
        } else if (request.action === 'addScrapedData') {
            const result = await scraper.addData(request.data);
            sendResponse(result);

        } else if (request.action === 'createCollection') {
            const result = await scraper.createCollection(request.name);
            sendResponse(result);

        } else if (request.action === 'deleteCollection') {
            const result = await scraper.deleteCollection(request.name);
            sendResponse(result);

        } else if (request.action === 'setActiveCollection') {
            const result = await scraper.setActiveCollection(request.name);
            sendResponse(result);

        } else if (request.action === 'getCollections') {
            await scraper.loadCollections();
            sendResponse({
                collections: scraper.getCollections(),
                active: scraper.activeCollection
            });

        } else if (request.action === 'clearCollection') {
            const result = await scraper.clearActiveCollection();
            sendResponse(result);

        } else if (request.action === 'exportCollection') {
            const result = scraper.exportAs(request.name, request.format);
            sendResponse(result);

        } else if (request.action === 'completeRow') {
            await scraper.completeRow();
            sendResponse({ success: true });
        }
    } catch (err) {
        console.error('Background script error:', err);
        sendResponse({ error: err.message });
    }
}

// --- Tab Updates (Page Loads) ---

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
    const data = await chrome.storage.local.get(['isPlaying', 'isRecording']);

    // Track URL changes during recording
    // This captures both manual URL entry AND button-triggered navigation
    if (data.isRecording) {
        // Get active tab to check if this is the tab being recorded
        const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });

        if (activeTab && activeTab.id === tabId) {
            // Method 1: Direct URL change (manual entry)
            if (changeInfo.url) {
                await recorder.recordNavigation(changeInfo.url);
            }
            // Method 2: Navigation via button/link (status changes to loading with new URL)
            else if (changeInfo.status === 'loading' && tab.url) {
                await recorder.recordNavigation(tab.url);
            }
        }
    }

    if (changeInfo.status === 'complete') {
        // Check Recorder State
        if (data.isRecording) {
            // Re-inject/Re-start recorder logic if page refreshed
            chrome.tabs.sendMessage(tabId, { action: 'startRecording' }).catch(() => { });
        }

        // Check Player State
        if (data.isPlaying) {
            console.log('[Background] Page load complete. Resuming player...');
            // Wait for content script to be ready
            setTimeout(() => {
                player.executeNextStep();
            }, 1000);
        }
    }
});

// --- Helper ---

function notifyActiveTab(action) {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        if (tabs[0]?.id) {
            chrome.tabs.sendMessage(tabs[0].id, { action }).catch(() => { });
        }
    });
}
