/**
 * Recorder Module
 * Handles the state of recording and buffering events.
 */
export class Recorder {
    constructor() {
        this.isRecording = false;
        this.currentEvents = [];
        this.startUrl = null;
        this.lastRecordedUrl = null;
    }

    async start(url) {
        this.isRecording = true;
        this.startUrl = url;
        this.lastRecordedUrl = url;
        this.currentEvents = [];

        // Save initial state immediately
        await chrome.storage.local.set({
            isRecording: true,
            currentEvents: [],
            startUrl: url,
            lastRecordedUrl: url
        });

        console.log('[Recorder] Started at', url);
        return { status: 'started' };
    }

    async stop() {
        if (!this.isRecording) return null;

        this.isRecording = false;

        // Persist final state
        await chrome.storage.local.set({
            isRecording: false
        });

        console.log('[Recorder] Stopped. Events:', this.currentEvents.length);

        return {
            startUrl: this.startUrl,
            events: this.currentEvents
        };
    }

    addEvent(event) {
        if (!this.isRecording) return;

        // Add timestamp if missing
        if (!event.timestamp) event.timestamp = Date.now();

        this.currentEvents.push(event);

        // Sync to storage (optional optimization: debounce this if performance issues arise)
        chrome.storage.local.set({ currentEvents: this.currentEvents });
    }

    async recordNavigation(url) {
        if (!this.isRecording) return;

        // Normalize URLs for comparison (remove trailing slashes, fragments)
        const normalizeUrl = (u) => {
            try {
                const urlObj = new URL(u);
                return urlObj.origin + urlObj.pathname.replace(/\/$/, '') + urlObj.search;
            } catch {
                return u;
            }
        };

        const normalizedUrl = normalizeUrl(url);
        const normalizedLast = normalizeUrl(this.lastRecordedUrl || '');

        // Only record if URL actually changed
        if (normalizedUrl !== normalizedLast) {
            this.lastRecordedUrl = url;

            const navEvent = {
                type: 'navigate',
                url: url,
                timestamp: Date.now()
            };

            this.addEvent(navEvent);

            // Update storage
            await chrome.storage.local.set({ lastRecordedUrl: url });

            console.log('[Recorder] Navigation recorded:', url);
        }
    }
}
