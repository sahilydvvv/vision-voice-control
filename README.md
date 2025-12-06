# Vision-Voice-Control

**Vision-Voice-Control** is an advanced AI desktop agent that allows you to control your computer entirely through voice commands. Powered by Google's **Gemini 1.5 Flash**, it possesses "vision" capabilities, allowing it to see your screen, identify UI elements, and interact with them intelligently—just like a human would.

## 🚀 Features

*   **Voice Activation**: Hands-free control using natural language.
*   **AI Vision**: "Sees" your screen to find buttons, icons, and search bars dynamically.
*   **Smart Planning**: Breaks down complex instructions (e.g., "search YouTube for funny cat videos") into precise mouse and keyboard actions.
*   **Cross-Platform Core**: Built with Node.js and React.

## 🛠️ Prerequisites

Before you begin, ensure you have the following installed:
*   **Node.js** (v16 or higher)
*   **Git**

You will also need a **Google Gemini API Key**.

## 📦 Installation & Setup

The project consists of three parts: the Backend (Brain), the Local Client (Hands), and the Frontend (Ears). You need to set up and run all three.

### 1. Clone the Repository
```bash
git clone https://github.com/YOUR_USERNAME/vision-voice-control.git
cd vision-voice-control
```

### 2. Backend Setup (The Brain)
This handles the AI logic and planning.
```bash
cd backend
npm install
```
**Configuration:**
Create a `.env` file in the `backend` folder and add your API key:
```env
GEMINI_API_KEY=your_actual_api_key_here
```
**Start:**
```bash
node server.js
```

### 3. Local Client Setup (The Hands)
This runs on the machine you want to control. It executes mouse clicks and keyboard presses.
```bash
cd ../local-client
npm install
node client.js
```

### 4. Frontend Setup (The Ears)
This is the web interface that listens to your voice.
```bash
cd ../frontend/assistant
npm install
npm run dev
```

## 🎮 How to Use

1.  Ensure **all three terminals** are running (Backend, Client, and Frontend).
2.  Open the Frontend URL provided by Vite (usually `http://localhost:5173`) in your browser.
3.  **Start Interaction:**
    You **MUST** say the wake word **"ok"** at the start of your command.

    *   **Correct:** *"ok open notepad and type hello world"*
    *   **Correct:** *"ok search google for the weather"*
    *   *Incorrect:* *"open notepad"* (will be ignored)

## 🏗️ Architecture

*   **Frontend**: Captures voice input and converts it to text.
*   **Backend**: Receives the text, sends screenshots to Gemini AI, and generates a plan of action (JSON).
*   **Local Client**: Connects via WebSocket to the backend and executes the physical actions (Mouse Move, Click, Type) on your computer.
