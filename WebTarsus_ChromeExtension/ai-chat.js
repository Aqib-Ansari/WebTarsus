/**
 * WebTarsus AI Chat Client
 * 
 * WebSocket client that communicates with the WebTarsus AI backend.
 * Used by both the dashboard and popup to send natural language commands
 * and receive streaming responses from the AI agent.
 * 
 * @example
 *   const chat = new AIChatClient();
 *   chat.onMessage = (msg) => console.log(msg);
 *   await chat.connect();
 *   chat.sendBrowserTask("Go to google and search for cats");
 */

class AIChatClient {
    constructor(serverUrl = 'ws://localhost:8765/ws/chat') {
        this.serverUrl = serverUrl;
        this.ws = null;
        this.connected = false;
        this.reconnectAttempts = 0;
        this.maxReconnectAttempts = 5;
        this.reconnectDelay = 2000;

        // Action executor for running AI commands in the browser
        this.executor = new AIActionExecutor();

        // Callbacks
        this.onMessage = null;       // (msg: {type, content, workflow?}) => void
        this.onConnected = null;     // () => void
        this.onDisconnected = null;  // () => void
        this.onError = null;         // (error) => void
    }

    /**
     * Connect to the AI backend WebSocket server.
     */
    async connect() {
        return new Promise((resolve, reject) => {
            try {
                this.ws = new WebSocket(this.serverUrl);

                this.ws.onopen = () => {
                    console.log('🔌 Connected to AI backend');
                    this.connected = true;
                    this.reconnectAttempts = 0;
                    if (this.onConnected) this.onConnected();
                    resolve();
                };

                this.ws.onmessage = async (event) => {
                    try {
                        const msg = JSON.parse(event.data);

                        // If backend asks us to execute an action in the browser
                        if (msg.type === 'execute_action' && msg.action) {
                            await this._handleExecuteAction(msg.action);
                            return;
                        }

                        // Regular messages go to the UI callback
                        if (this.onMessage) this.onMessage(msg);
                    } catch (e) {
                        console.error('Failed to parse message:', e);
                    }
                };

                this.ws.onclose = () => {
                    console.log('🔌 Disconnected from AI backend');
                    this.connected = false;
                    if (this.onDisconnected) this.onDisconnected();
                    this._attemptReconnect();
                };

                this.ws.onerror = (error) => {
                    console.error('WebSocket error:', error);
                    if (this.onError) this.onError(error);
                    if (!this.connected) {
                        reject(new Error('Failed to connect to AI backend'));
                    }
                };

            } catch (err) {
                reject(err);
            }
        });
    }

    /**
     * Disconnect from the server.
     */
    disconnect() {
        this.maxReconnectAttempts = 0; // Prevent reconnect
        if (this.ws) {
            this.ws.close();
            this.ws = null;
        }
        this.connected = false;
    }

    /**
     * Send a natural language browser task.
     * @param {string} message - e.g. "Go to amazon.com and search for headphones"
     */
    sendBrowserTask(message) {
        this._send({
            type: 'browser_task',
            message: message,
        });
    }

    /**
     * Send a workflow edit request.
     * @param {string} message - e.g. "Make the date field yesterday"
     * @param {object} workflow - The full workflow object to edit
     */
    sendEditWorkflow(message, workflow) {
        this._send({
            type: 'edit_workflow',
            message: message,
            workflow: workflow,
        });
    }

    /**
     * Send a full AI automation task.
     * The AI agent will autonomously plan and execute all browser actions.
     * Uses your Chrome profile (cookies, logins preserved).
     * @param {string} message - e.g. "Go to amazon and search for wireless headphones"
     */
    sendFullAuto(message) {
        this._send({
            type: 'full_auto',
            message: message,
        });
    }

    /**
     * Stop the currently running task.
     */
    sendStop() {
        this._send({ type: 'stop_task' });
    }

    /**
     * Check if connected to the backend.
     */
    isConnected() {
        return this.connected && this.ws && this.ws.readyState === WebSocket.OPEN;
    }

    // ─── Private ───

    /**
     * Handle an execute_action message from the backend.
     * Runs the action in the user's Chrome and sends the result back.
     */
    async _handleExecuteAction(action) {
        try {
            console.log('🤖 Executing AI action:', action);
            const result = await this.executor.execute(action);
            console.log('✅ Action result:', result);

            // Auto-capture screenshot after action for visual context
            let screenshotData = null;
            try {
                const tab = await this.executor.getActiveTab();
                // Small delay to let the page settle after action
                await new Promise(r => setTimeout(r, 300));
                screenshotData = await chrome.tabs.captureVisibleTab(tab.windowId, {
                    format: 'jpeg',
                    quality: 50  // Lower quality = smaller payload
                });
            } catch (screenshotErr) {
                console.warn('📸 Screenshot failed (non-critical):', screenshotErr.message);
            }

            // Send result + screenshot back to backend
            this._send({
                type: 'action_result',
                result: result,
                screenshot: screenshotData,  // base64 data URL or null
            });
        } catch (err) {
            console.error('❌ Action execution failed:', err);
            this._send({
                type: 'action_result',
                result: { success: false, result: `Execution error: ${err.message}` },
                screenshot: null,
            });
        }
    }

    _send(data) {
        if (!this.isConnected()) {
            console.error('Not connected to AI backend');
            if (this.onError) {
                this.onError(new Error('Not connected to AI backend. Make sure the server is running on ' + this.serverUrl));
            }
            return;
        }
        this.ws.send(JSON.stringify(data));
    }

    _attemptReconnect() {
        if (this.reconnectAttempts >= this.maxReconnectAttempts) return;

        this.reconnectAttempts++;
        console.log(`🔄 Reconnecting (${this.reconnectAttempts}/${this.maxReconnectAttempts})...`);

        setTimeout(() => {
            this.connect().catch(() => {
                // Will auto retry via onclose
            });
        }, this.reconnectDelay * this.reconnectAttempts);
    }
}

// Make available globally
window.AIChatClient = AIChatClient;
