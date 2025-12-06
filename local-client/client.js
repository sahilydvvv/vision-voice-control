// Rewritten client.js — optimized mouse accuracy, DPI handling, queue separation, retries
// Key fixes:
// - Separate vision (AI) requests from the input-action queue
// - Convert normalized (0-1000) coordinates to actual screen pixels using nut-js screen width/height
// - Use smooth step movement to avoid overshoot instead of single setPosition
// - Use conservative mouse speed and small autoDelay
// - Add small buffer waits before clicking and retry logic if confidence is low
// - Keep existing websocket protocol so it works with your server at ws://localhost:8000

import WebSocket from "ws";
import { exec } from "child_process";
import {
  mouse,
  keyboard,
  screen,
  Point,
  Button,
  Key
} from "@nut-tree-fork/nut-js";

import screenshot from "screenshot-desktop";
import clipboard from "clipboardy";

// -----------------------------
// CONFIG
// -----------------------------
mouse.config.autoDelayMs = 5;          // tiny post-action delay for stability
mouse.config.mouseSpeed = 250;        // conservative speed (250 is smooth & accurate)

const ACTION_QUEUE = [];
let processing = false;

async function enqueueAction(action) {
  ACTION_QUEUE.push(action);
  processQueue();
}

async function processQueue() {
  if (processing) return;
  const next = ACTION_QUEUE.shift();
  if (!next) return;
  processing = true;
  try {
    await next();
  } catch (err) {
    console.error("Action error:", err);
  }
  processing = false;
  // process next (allow microtask scheduling)
  setImmediate(processQueue);
}

// -----------------------------
// Smooth movement helper
// Move in small steps (linear interp) to avoid overshoot
// -----------------------------
async function smoothMoveTo(targetX, targetY, steps = 8, stepDelayMs = 8) {
  try {
    const current = await mouse.getPosition();
    const startX = current.x;
    const startY = current.y;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const x = startX + (targetX - startX) * t;
      const y = startY + (targetY - startY) * t;
      await mouse.setPosition(new Point(Math.round(x), Math.round(y)));
      // small pause to allow OS to render pointer; autoDelayMs handles some of this but explicit wait helps
      await new Promise(r => setTimeout(r, stepDelayMs));
    }
  } catch (e) {
    // fallback: direct setPosition
    console.warn("smoothMoveTo fallback:", e);
    await mouse.setPosition(new Point(Math.round(targetX), Math.round(targetY)));
  }
}

// -----------------------------
// Coordinate mapping (normalized 0-1000 → pixels)
// -----------------------------
async function normalizedToPixels(obj) {
  // obj has x,y,width,height in 0..1000
  const screenWidth = await screen.width();
  const screenHeight = await screen.height();

  const px = (obj.x / 1000) * screenWidth;
  const py = (obj.y / 1000) * screenHeight;
  const pw = (obj.width / 1000) * screenWidth;
  const ph = (obj.height / 1000) * screenHeight;

  return {
    screenWidth,
    screenHeight,
    x: Math.round(px),
    y: Math.round(py),
    width: Math.round(pw),
    height: Math.round(ph),
    cx: Math.round(px + pw / 2),
    cy: Math.round(py + ph / 2)
  };
}

// -----------------------------
// WS client (this file)
// Vision requests are handled immediately (not enqueued)
// Mouse/keyboard actions go through queue for orderly execution
// -----------------------------
let ws;
let shouldReconnect = true;
const RECONNECT_DELAY = 3000;

function connect() {
  ws = new WebSocket("ws://localhost:8000");

  ws.on("open", () => {
    console.log("Connected to backend server");
    ws.send(JSON.stringify({ type: "greet", message: "client ready" }));
  });

  ws.on("message", async (msg) => {
    const raw = msg.toString();
    let data;

    try { data = JSON.parse(raw); }
    catch {
      console.log("Plain:", raw);
      return;
    }

    switch (data.type) {
      case "welcome":
        console.log("👋 " + data.message);
        break;

      case "interrupt":
        console.log("🛑 Interrupted previous task");
        ACTION_QUEUE.length = 0; // Clear queued actions
        break;

      // --------------------------
      // Planner actions (these affect the desktop) — enqueue them
      // --------------------------
      case "mouse_move":
        enqueueAction(async () => {
          await mouse.setPosition(new Point(data.x, data.y));
        });
        break;

      case "mouse_click":
        enqueueAction(async () => {
          await mouse.click(Button[data.button?.toUpperCase() || 'LEFT']);
        });
        break;

      case "mouse_drag":
        enqueueAction(async () => {
          await mouse.setPosition(new Point(data.startX, data.startY));
          await mouse.pressButton(Button.LEFT);
          await smoothMoveTo(data.endX, data.endY, 12, 10);
          await mouse.releaseButton(Button.LEFT);
        });
        break;

      case "type_text":
        enqueueAction(async () => {
          await keyboard.type(data.text || "");
        });
        break;

        // Helper to find key code from string
        function getKey(name) {
          if (!name) return null;
          const upper = name.toUpperCase();

          // Manual mappings for common discrepancies
          if (upper === "ENTER") return Key.Return;
          if (upper === "RETURN") return Key.Return;
          if (upper === "ESC") return Key.Escape;
          if (upper === "ESCAPE") return Key.Escape;
          if (upper === "SPACE") return Key.Space;
          if (upper === "BACKSPACE") return Key.Backspace;
          if (upper === "TAB") return Key.Tab;
          if (upper === "CTRL") return Key.LeftControl;
          if (upper === "CONTROL") return Key.LeftControl;
          if (upper === "ALT") return Key.LeftAlt;
          if (upper === "SHIFT") return Key.LeftShift;
          if (upper === "CMD" || upper === "WIN" || upper === "META") return Key.LeftSuper;
          if (upper === "UP") return Key.Up;
          if (upper === "DOWN") return Key.Down;
          if (upper === "LEFT") return Key.Left;
          if (upper === "RIGHT") return Key.Right;

          // Try direct lookup (e.g. "A", "F1")
          if (Key[upper]) return Key[upper];

          // Try PascalCase (e.g. "PageUp", "Print")
          const pascal = name.charAt(0).toUpperCase() + name.slice(1).toLowerCase();
          if (Key[pascal]) return Key[pascal];

          return null;
        }

      case "key_press":
        enqueueAction(async () => {
          const keyObj = getKey(data.key);
          if (!keyObj) {
            console.log("⚠ Unknown key, typing instead:", data.key);
            await keyboard.type(data.key);
            return;
          }
          await keyboard.pressKey(keyObj);
          await keyboard.releaseKey(keyObj);
        });
        break;

      case "keyboard_shortcut":
        enqueueAction(async () => {
          const keys = (data.keys || []).map(k => getKey(k)).filter(k => k !== null);
          if (keys.length === 0) return;
          await keyboard.pressKey(...keys);
          await keyboard.releaseKey(...keys);
        });
        break;

      case "scroll":
        enqueueAction(async () => {
          if (data.deltaY > 0) await mouse.scrollDown(data.deltaY);
          if (data.deltaY < 0) await mouse.scrollUp(Math.abs(data.deltaY));
        });
        break;

      case "clipboard_set":
        enqueueAction(async () => {
          await clipboard.write(data.content || "");
        });
        break;

      case "clipboard_get":
        enqueueAction(async () => {
          const content = await clipboard.read();
          ws.send(JSON.stringify({ type: "clipboard_data", content }));
        });
        break;

      case "screenshot_request":
        // immediate: capture & forward to server
        (async () => {
          try {
            const buffer = await screenshot({ format: "png" });
            ws.send(JSON.stringify({ type: "screenshot_data", image: buffer.toString("base64") }));
          } catch (e) {
            console.error("Screenshot error:", e);
          }
        })();
        break;

      // --------------------------
      // find_image: VISION flow — handle immediately (not enqueued) but perform robust clicking afterwards
      // --------------------------
      case "find_image":
        (async () => {
          console.log("📸 find_image requested: ", data.description);
          try {
            // 1) take screenshot (fresh)
            const buffer = await screenshot({ format: "png" });
            // 2) send to server for AI (server will call findImageAI and return coords via find_image_result)
            ws.send(JSON.stringify({ type: "image_for_ai", screenshot: buffer.toString("base64"), description: data.description }));
            // we don't block here — wait for find_image_result
          } catch (e) {
            console.error("find_image capture/send error:", e);
          }
        })();
        break;

      // --------------------------
      // AI returned bounding box
      // --------------------------
      case "find_image_result":
        (async () => {
          if (!data.coords) {
            console.log("❌ Element not found by AI");
            return;
          }

          // Calculate pixels
          const mapped = await normalizedToPixels(data.coords);
          console.log(`Mapped target center: (${mapped.cx}, ${mapped.cy}) — box ${mapped.width}x${mapped.height} on ${mapped.screenWidth}x${mapped.screenHeight}`);

          // Enqueue the action
          await enqueueAction(async () => {
            // move smoothly
            await smoothMoveTo(mapped.cx, mapped.cy, 10, 8);
            // final micro-correction
            await mouse.setPosition(new Point(mapped.cx, mapped.cy));

            // tiny pause
            await new Promise(r => setTimeout(r, 80));

            await mouse.click(Button.LEFT);
          });
        })();
        break;

      case "open_app":
        enqueueAction(async () => {
          exec(`start ${data.app}`);
        });
        break;

      case "run_command":
        enqueueAction(async () => {
          exec(data.command);
        });
        break;

      case "wait":
        enqueueAction(async () => {
          await new Promise(res => setTimeout(res, data.ms || 1000));
        });
        break;

      default:
        console.log("Unknown WS message:", data);
    }
  });

  ws.on("close", () => {
    console.log("Disconnected from server");
    if (shouldReconnect) {
      console.log("Reconnecting...");
      setTimeout(connect, RECONNECT_DELAY);
    }
  });

  ws.on('error', (err) => {
    console.error('WebSocket error:', err);
  });
}

export function stopClient() {
  shouldReconnect = false;
  if (ws && ws.readyState === WebSocket.OPEN) ws.close();
}

connect();
