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

const app = express();
app.use(cors());
app.use(express.json());

const PORT = 4000;

let latestText = "";
let latestPlan = [];
let history = [];

let userMemory = {
  defaultBrowser: "chrome",
  preferredSearchEngine: "google",
  favoriteEditor: "code"
};

app.post("/speech", async (req, res) => {
  latestText = req.body.transcript;
  console.log("\n==== SPEECH RECEIVED ====\n", latestText);

  history.push({ role: "user", content: latestText });
  if (history.length > 10) history.shift();

  const rawPlan = await planActions(latestText, userMemory, history);
  latestPlan = autoFixPlan(rawPlan);

  console.log("Planner returned:", latestPlan);

  history.push({ role: "assistant", content: JSON.stringify(latestPlan) });
  if (history.length > 10) history.shift();

  broadcastInterrupt();
  broadcastPlan(latestPlan);

  res.json({ message: "Speech received", text: latestText });
});

function autoFixPlan(plan) {
  const fixed = [];

  for (let step of plan) {
    if (step.type === "find_image") {
      fixed.push({ type: "screenshot_request" });
      fixed.push(step);
    } else {
      fixed.push(step);
    }
  }
  return fixed;
}

app.listen(PORT, () => {
  console.log(`HTTP server running on port ${PORT}`);
});

const wss = new WebSocketServer({ port: 8000 });
console.log("WebSocket server running at ws://localhost:8000");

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

wss.on("connection", (ws) => {
  console.log("Client connected");

  ws.send(JSON.stringify({ type: "welcome", message: "Connected to automation server" }));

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

      case "greet":
        console.log("Client greet:", data.message);
        break;

      case "web_search": {
        const result = await webSearch(data.description);
        ws.send(JSON.stringify({ type: "web_result", result }));
        break;
      }

      case "image_for_ai": {
        try {
          const coords = await findImageAI(data.screenshot, data.description);
          ws.send(JSON.stringify({ type: "find_image_result", coords, description: data.description }));
        } catch (e) {
          console.error("Vision error:", e);
          ws.send(JSON.stringify({ type: "find_image_result", coords: null }));
        }
        break;
      }

      case "clipboard_get": {
        const content = await clipboard.read();
        ws.send(JSON.stringify({ type: "clipboard_data", content }));
        break;
      }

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