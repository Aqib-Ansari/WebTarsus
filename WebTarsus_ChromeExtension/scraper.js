/**
 * Scraper Module
 * Handles data scraping, collection management, and export functionality
 * 
 * @author WebTarsus Team
 */

export class Scraper {
    constructor() {
        this.collections = {};
        this.activeCollection = null;
        this.loadCollections();
    }

    /**
     * Load collections from Chrome storage
     */
    async loadCollections() {
        const result = await chrome.storage.local.get(['scrapeCollections', 'activeCollection']);
        this.collections = result.scrapeCollections || {};
        this.activeCollection = result.activeCollection || null;
    }

    /**
     * Save collections to Chrome storage
     */
    async saveCollections() {
        await chrome.storage.local.set({
            scrapeCollections: this.collections,
            activeCollection: this.activeCollection
        });
    }

    /**
     * Create a new named collection
     * @param {string} name - Collection name
     */
    async createCollection(name) {
        if (!name || this.collections[name]) {
            return { error: 'Collection already exists or invalid name' };
        }

        this.collections[name] = {
            name: name,
            createdAt: Date.now(),
            columns: [],
            rows: []
        };

        this.activeCollection = name;
        await this.saveCollections();
        return { success: true, name };
    }

    /**
     * Delete a collection
     * @param {string} name - Collection name
     */
    async deleteCollection(name) {
        if (!this.collections[name]) {
            return { error: 'Collection not found' };
        }

        delete this.collections[name];

        if (this.activeCollection === name) {
            this.activeCollection = Object.keys(this.collections)[0] || null;
        }

        await this.saveCollections();
        return { success: true };
    }

    /**
     * Set active collection
     * @param {string} name - Collection name
     */
    async setActiveCollection(name) {
        if (!this.collections[name]) {
            return { error: 'Collection not found' };
        }
        this.activeCollection = name;
        await this.saveCollections();
        return { success: true };
    }

    /**
     * Get all collections
     */
    getCollections() {
        return this.collections;
    }

    /**
     * Get active collection data
     */
    getActiveCollection() {
        if (!this.activeCollection) return null;
        return this.collections[this.activeCollection];
    }

    /**
     * Add scraped data to active collection
     * @param {Object} data - Scraped data { type, value, selector, url }
     */
    async addData(data) {
        if (!this.activeCollection) {
            // Auto-create a default collection
            await this.createCollection('Default Collection');
        }

        const collection = this.collections[this.activeCollection];

        // Add column if new
        const columnName = data.label || data.type || 'value';
        if (!collection.columns.includes(columnName)) {
            collection.columns.push(columnName);
        }

        // Add or append to row
        const lastRow = collection.rows[collection.rows.length - 1];

        // If last row is incomplete or we're starting new row
        if (!lastRow || lastRow._complete) {
            collection.rows.push({
                [columnName]: data.value,
                _url: data.url,
                _timestamp: Date.now()
            });
        } else {
            lastRow[columnName] = data.value;
        }

        await this.saveCollections();
        return { success: true, collection: this.activeCollection };
    }

    /**
     * Mark current row as complete (move to next row on next add)
     */
    async completeRow() {
        if (!this.activeCollection) return;

        const collection = this.collections[this.activeCollection];
        const lastRow = collection.rows[collection.rows.length - 1];

        if (lastRow) {
            lastRow._complete = true;
        }

        await this.saveCollections();
    }

    /**
     * Clear all data from active collection
     */
    async clearActiveCollection() {
        if (!this.activeCollection) return { error: 'No active collection' };

        this.collections[this.activeCollection].rows = [];
        await this.saveCollections();
        return { success: true };
    }

    /**
     * Export collection to specified format
     * @param {string} collectionName - Collection to export
     * @param {string} format - 'txt', 'csv', 'json', 'xlsx'
     */
    exportAs(collectionName, format) {
        const collection = this.collections[collectionName];
        if (!collection) return null;

        const columns = collection.columns.filter(c => !c.startsWith('_'));
        const rows = collection.rows;

        switch (format) {
            case 'txt':
                return this.exportAsTxt(columns, rows);
            case 'csv':
                return this.exportAsCsv(columns, rows);
            case 'json':
                return this.exportAsJson(columns, rows);
            default:
                return null;
        }
    }

    /**
     * Export as plain text
     */
    exportAsTxt(columns, rows) {
        let output = columns.join('\t') + '\n';
        output += '='.repeat(50) + '\n';

        rows.forEach(row => {
            const values = columns.map(col => row[col] || '');
            output += values.join('\t') + '\n';
        });

        return {
            content: output,
            mimeType: 'text/plain',
            extension: 'txt'
        };
    }

    /**
     * Export as CSV
     */
    exportAsCsv(columns, rows) {
        const escapeCSV = (val) => {
            if (val === null || val === undefined) return '';
            const str = String(val);
            if (str.includes(',') || str.includes('"') || str.includes('\n')) {
                return '"' + str.replace(/"/g, '""') + '"';
            }
            return str;
        };

        let output = columns.map(escapeCSV).join(',') + '\n';

        rows.forEach(row => {
            const values = columns.map(col => escapeCSV(row[col]));
            output += values.join(',') + '\n';
        });

        return {
            content: output,
            mimeType: 'text/csv',
            extension: 'csv'
        };
    }

    /**
     * Export as JSON
     */
    exportAsJson(columns, rows) {
        const cleanRows = rows.map(row => {
            const cleanRow = {};
            columns.forEach(col => {
                cleanRow[col] = row[col] || '';
            });
            return cleanRow;
        });

        return {
            content: JSON.stringify(cleanRows, null, 2),
            mimeType: 'application/json',
            extension: 'json'
        };
    }
}
