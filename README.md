# WebTarsus (WebTarsus)

Welcome to **WebTarsus** (also known as WebTarsus)! This repository contains the complete solution for an intelligent browser automation and workflow recording system. It is composed of two main components: a Chrome Extension (`WebTarsus_ChromeExtension`) and a Python backend API (`WebTarsus_backend`).

## Project Structure

```
WebTarsus/
├── WebTarsus_ChromeExtension/      # Chrome Extension (Manifest V3)
└── WebTarsus_backend/   # Python FastAPI Backend
```

## 1. WebTarsus Live (Chrome Extension)
WebTarsus is a powerful Chrome Extension that allows users to record, edit, replay, loop, and scrape browser interactions without writing any code.

### Features:
- **Record & Playback**: Capture clicks, typing, and navigation, and replay them with automated retries and element-wait strategies.
- **Loops & Variables**: Loop subsets of steps with variable substitution from manual data or CSV.
- **Web Scraping**: Built-in context menu for scraping text, links, and HTML into exportable datasets.
- **Full-Featured Editors**: Features a visually rich Dashboard and a detailed Editor with a glassmorphism design.

### Installation
1. Open Chrome and go to `chrome://extensions/`.
2. Enable **Developer mode**.
3. Click **Load unpacked** and select the `WebTarsus_ChromeExtension/` directory.

## 2. WebTarsus Backend (Python API)
The backend provides AI-driven capabilities and extended services over websockets and HTTP. It uses advanced agents (`browser-use`, `langchain`, `langgraph`) alongside `playwright` for deep web integration and intelligence.

### Tech Stack:
- **FastAPI** & **Uvicorn**
- **Playwright**
- **LangChain** / **LangGraph** / **Browser-use**
- **WebSockets**

### Installation
1. Navigate to `WebTarsus_backend/`.
2. Create a virtual environment and activate it.
3. Install dependencies:
   ```bash
   pip install -r requirements.txt
   ```
4. Copy `.env.example` to `.env` and fill in your keys (e.g., OpenAI, Google GenAI).
5. Start the server (usually via Uvicorn):
   ```bash
   uvicorn main:app --reload
   ```

---
*For a more detailed breakdown of the extension's architecture and modules, see `WebTarsus_ChromeExtension/Project_Docs/WebTarsus_project_documentation.md.resolved`.*
