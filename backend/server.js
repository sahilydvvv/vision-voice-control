// Optimized server.js rewrite
// Features:
// - Uses gemini-1.5-flash for faster vision
// - Auto-inserts screenshot_request before find_image
// - Cleans WebSocket broadcasting
// - Adds queue stabilization
// - Fully compatible with your rewritten client.js

import "dotenv/config";
import express from "express";
import { WebSocketServer } from "ws";
import cors from "cors";
import fs from "fs";
import clipboard from "clipboardy";

import {
  planActions,
  webSearch,
  findImageAI
} from "./gemini.js";

// ----------------------------
// EXPRESS SETUP
// ----------------------------
const app = express();
app.use(cors());
app.use(express.json());

const PORT = 4000;

// ----------------------------
// GLOBAL MEMORY & HISTORY
// ----------------------------
let latestText = "";
let latestPlan = [];
let history = [];   // last 10 user + assistant messages

let userMemory = {
  defaultBrowser: "chrome",
  preferredSearchEngine: "google",
  favoriteEditor: "code"
};

// ----------------------------
// SPEECH ENDPOINT: MAIN ENTRY
// ----------------------------
app.post("/speech", async (req, res) => {
  latestText = req.body.transcript;
  console.log("\n==== SPEECH RECEIVED ====\n", latestText);

  // Add user message to history
  history.push({ role: "user", content: latestText });
  if (history.length > 10) history.shift();

  // Generate plan (planner uses memory + history)
  const rawPlan = await planActions(latestText, userMemory, history);
  latestPlan = autoFixPlan(rawPlan);

  console.log("Planner returned:", latestPlan);

  // Save assistant plan to history
  history.push({ role: "assistant", content: JSON.stringify(latestPlan) });
  if (history.length > 10) history.shift();

  // Broadcast everything to connected clients
  broadcastInterrupt();
  broadcastPlan(latestPlan);

  res.json({ message: "Speech received", text: latestText });
});

// ----------------------------
// AUTO-FIX PLAN
// Adds screenshot_request before find_image
// ----------------------------
function autoFixPlan(plan) {
  const fixed = [];

  for (let step of plan) {
    if (step.type === "find_image") {
      // insert screenshot_request BEFORE find_image
      fixed.push({ type: "screenshot_request" });
      fixed.push(step);
    } else {
      fixed.push(step);
    }
  }
  return fixed;
}

// ----------------------------
// HTTP SERVER
// ----------------------------
app.listen(PORT, () => {
  console.log(`HTTP server running on port ${PORT}`);
});

// ----------------------------
// WEBSOCKET SERVER
// ----------------------------
const wss = new WebSocketServer({ port: 8000 });
console.log("WebSocket server running at ws://localhost:8000");

// Broadcast helper
function broadcast(type, data = {}) {
  wss.clients.forEach(client => {
    if (client.readyState === 1) {
      client.send(JSON.stringify({ type, ...data }));
    }
  });
}

function broadcastInterrupt() {
  broadcast("interrupt");
}

function broadcastPlan(plan) {
  wss.clients.forEach(client => {
    if (client.readyState !== 1) return;
    for (const step of plan) {
      client.send(JSON.stringify(step));
    }
  });
}

// ----------------------------
// HANDLE CLIENT MESSAGES
// ----------------------------
wss.on("connection", (ws) => {
  console.log("Client connected");

  // greet
  ws.send(JSON.stringify({ type: "welcome", message: "Connected to automation server" }));

  // send last plan if exists
  if (latestPlan.length > 0) {
    for (const step of latestPlan) ws.send(JSON.stringify(step));
  }

  ws.on("message", async (msg) => {
    let data;
    try { data = JSON.parse(msg.toString()); }
    catch {
      console.log("Plain message:", msg.toString());
      return;
    }

    switch (data.type) {

      // ----------------------------
      // GREET
      // ----------------------------
      case "greet":
        console.log("Client greet:", data.message);
        break;

      // ----------------------------
      // WEB SEARCH
      // ----------------------------
      case "web_search": {
        const result = await webSearch(data.description);
        ws.send(JSON.stringify({ type: "web_result", result }));
        break;
      }

      // ----------------------------
      // GEMINI VISION — FIND IMAGE
      // ----------------------------
      case "image_for_ai": {
        // We call findImageAI with a model optimized for vision
        try {
          const coords = await findImageAI(data.screenshot, data.description);
          ws.send(JSON.stringify({ type: "find_image_result", coords, description: data.description }));
        } catch (e) {
          console.error("Vision error:", e);
          ws.send(JSON.stringify({ type: "find_image_result", coords: null }));
        }
        break;
      }

      // ----------------------------
      // CLIPBOARD GET
      // ----------------------------
      case "clipboard_get": {
        const content = await clipboard.read();
        ws.send(JSON.stringify({ type: "clipboard_data", content }));
        break;
      }

      // ----------------------------
      // SAVE SCREENSHOT
      // ----------------------------
      case "screenshot_data": {
        const dir = "./screenshots";
        if (!fs.existsSync(dir)) fs.mkdirSync(dir);
        const filePath = `${dir}/screenshot_${Date.now()}.png`;
        const buffer = Buffer.from(data.image, "base64");
        fs.writeFileSync(filePath, buffer);
        console.log("Screenshot saved to:", filePath);

        ws.send(JSON.stringify({ type: "screenshot_saved", path: filePath }));
        break;
      }

      default:
        console.log("Unknown message from client:", data);
    }
  });
});