/**
 * Player Module
 * 
 * Handles playback of recorded automations including:
 * - Sequential step execution
 * - Loop handling with data iteration
 * - Variable substitution in values and URLs
 * 
 * @author WebTarsus Team
 */
export class Player {
    constructor() {
        this.isPlaying = false;
        this.queue = [];
        this.currentIndex = 0;
        this.automationId = null;
        this.startUrl = null;

        // Loop state
        this.loopConfig = null;
        this.loopIteration = 0;
        this.loopData = [];
        this.originalQueue = [];
    }

    /**
     * Start playing an automation
     * @param {Object} automation - The automation object to play
     */
    async play(automation) {
        this.isPlaying = true;
        this.automationId = automation.id;
        this.startUrl = automation.startUrl;

        // Store original events for loop reset
        this.originalQueue = JSON.parse(JSON.stringify(automation.events || []));
        this.loopConfig = automation.loop || { enabled: false };

        // Initialize loop state
        if (this.loopConfig.enabled) {
            this.loopIteration = 0;
            this.loopData = this.loopConfig.data || [];

            // For count-based loops without data, create empty iterations
            if (this.loopConfig.type === 'count' && this.loopData.length === 0) {
                const count = this.loopConfig.count || 1;
                this.loopData = Array(count).fill({});
            }

            console.log(`[Player] Loop enabled: ${this.loopData.length} iterations`);
        }

        // Build initial queue with variable substitution
        this.queue = this.buildQueue();
        this.currentIndex = 0;

        await chrome.storage.local.set({
            isPlaying: true,
            playbackQueue: this.queue,
            playbackIndex: 0
        });

        console.log('[Player] Starting playback for:', automation.name);
        console.log('[Player] Total steps in queue:', this.queue.length);

        // Check if we need to navigate first
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

        if (this.startUrl && tab) {
            const currentUrl = tab.url.replace(/\/$/, "");
            const targetUrl = this.startUrl.replace(/\/$/, "");

            if (currentUrl !== targetUrl && (tab.url === 'chrome://newtab/' || !currentUrl.includes(targetUrl))) {
                console.log('[Player] Navigating to start URL:', this.startUrl);
                await chrome.tabs.update(tab.id, { url: this.startUrl });
                return { status: 'navigating' };
            }
        }

        this.executeNextStep();
        return { status: 'started' };
    }

    /**
     * Build the execution queue, handling loops and variable substitution
     * @returns {Array} - The built queue of events
     */
    buildQueue() {
        const events = this.originalQueue;
        const loop = this.loopConfig;

        if (!loop.enabled || this.loopData.length === 0) {
            // No loop - just return events with any variable substitution
            return events.map(e => this.substituteVariables(e, {}));
        }

        const queue = [];

        // Steps before loop (1-indexed, so startStep-1 is the array index)
        const preLoopEvents = events.slice(0, loop.startStep - 1);
        preLoopEvents.forEach(e => {
            queue.push(this.substituteVariables(e, {}));
        });

        // Looped steps
        const loopEvents = events.slice(loop.startStep - 1, loop.endStep);

        this.loopData.forEach((rowData, iterIndex) => {
            // Add built-in variables
            const data = {
                ...rowData,
                _index: iterIndex,
                _row: iterIndex + 1
            };

            loopEvents.forEach(e => {
                queue.push(this.substituteVariables(e, data));
            });
        });

        // Steps after loop
        const postLoopEvents = events.slice(loop.endStep);
        postLoopEvents.forEach(e => {
            queue.push(this.substituteVariables(e, {}));
        });

        return queue;
    }

    /**
     * Substitute variables in an event's values
     * @param {Object} event - The event object
     * @param {Object} data - The data object with variable values
     * @returns {Object} - New event with substituted values
     */
    substituteVariables(event, data) {
        const newEvent = JSON.parse(JSON.stringify(event));

        // Substitute in value
        if (newEvent.value) {
            newEvent.value = this.replaceVariables(newEvent.value, data);
        }

        // Substitute in URL (for navigate events)
        if (newEvent.url) {
            newEvent.url = this.replaceVariables(newEvent.url, data);
        }

        return newEvent;
    }

    /**
     * Replace {{variable}} placeholders in a string
     * @param {string} str - The string with placeholders
     * @param {Object} data - The data object
     * @returns {string} - The string with replacements
     */
    replaceVariables(str, data) {
        if (!str || typeof str !== 'string') return str;

        return str.replace(/\{\{(.+?)\}\}/g, (match, varName) => {
            const trimmedName = varName.trim();
            if (data.hasOwnProperty(trimmedName)) {
                return data[trimmedName];
            }
            // Return original if variable not found
            console.warn(`[Player] Variable not found: ${trimmedName}`);
            return match;
        });
    }

    /**
     * Stop playback
     */
    async stop() {
        this.isPlaying = false;
        this.queue = [];
        this.currentIndex = 0;
        this.loopIteration = 0;
        this.loopData = [];

        await chrome.storage.local.set({ isPlaying: false });
        console.log('[Player] Stopped');
    }

    /**
     * Execute the next step in the queue
     */
    async executeNextStep() {
        if (!this.isPlaying) return;

        if (this.currentIndex >= this.queue.length) {
            this.finish();
            return;
        }

        const event = this.queue[this.currentIndex];

        // Get active tab
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!tab) {
            console.error('[Player] No active tab found.');
            this.stop();
            return;
        }

        console.log(`[Player] Executing step ${this.currentIndex + 1}/${this.queue.length}`, event);

        // Handle navigation events
        if (event.type === 'navigate') {
            console.log('[Player] Navigating to:', event.url);
            await chrome.tabs.update(tab.id, { url: event.url });
            this.currentIndex++;
            await chrome.storage.local.set({ playbackIndex: this.currentIndex });
            // Tab onUpdated listener will resume execution
            return;
        }

        // Handle regular DOM events
        try {
            chrome.tabs.sendMessage(tab.id, {
                action: 'executeStep',
                event: event
            }).catch(err => {
                console.warn('[Player] Tab not ready or message failed:', err);
            });
        } catch (e) {
            console.error('[Player] Error sending message:', e);
        }
    }

    /**
     * Called when a step completes successfully
     */
    async stepComplete() {
        this.currentIndex++;
        await chrome.storage.local.set({ playbackIndex: this.currentIndex });

        // Small delay for visual pacing
        setTimeout(() => {
            this.executeNextStep();
        }, 500);
    }

    /**
     * Finish playback
     */
    async finish() {
        console.log('[Player] Playback complete.');
        this.stop();

        // Notify tab
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (tab) {
            chrome.tabs.sendMessage(tab.id, { action: 'playbackFinished' }).catch(() => { });
        }
    }
}
