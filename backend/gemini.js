// gemini.js
import "dotenv/config";
import { GoogleGenAI } from "@google/genai";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

// Helper to extract text from Gemini response
function extractText(response) {
  try {
    return response.candidates?.[0]?.content?.parts?.[0]?.text || "";
  } catch {
    return "";
  }
}

// Simple webSearch wrapper (LLM-only)
export async function webSearch(description) {
  try {
    const resp = await ai.models.generateContent({
      model: "gemini-2.0-flash",
      contents: [{ text: description }]
    });
    const text = extractText(resp);
    console.log("webSearch:", text);
    return text;
  } catch (err) {
    console.error("webSearch error:", err);
    return `Error: ${err?.message || err}`;
  }
}

// Vision: find image in screenshot (returns bbox or null)
export async function findImageAI(base64Image, description) {
  try {
    const prompt = `
You are a GUI element detector.
Find the element described: "${description}"
Return ONLY JSON object with keys: x, y, width, height, confidence
Coordinates must be 0-1000 (normalized).
Example: {"x": 500, "y": 500, "width": 100, "height": 50, "confidence": 0.9}
    `;

    const resp = await ai.models.generateContent({
      model: "gemini-2.0-flash",
      contents: [
        { text: prompt },
        { inlineData: { mimeType: "image/png", data: base64Image } }
      ]
    });

    const text = extractText(resp);
    console.log("findImageAI raw:", text);

    const match = text.match(/\{[\s\S]*\}/);
    if (!match) return null;
    try {
      const obj = JSON.parse(match[0]);
      return obj;
    } catch (e) {
      console.error("findImageAI parse error:", e);
      return null;
    }
  } catch (err) {
    console.error("findImageAI error:", err);
    return null;
  }
}

// ULTRA planner prompt (with YouTube safety)
// -----------------------------
// 3. ULTRA PLANNER
// -----------------------------
export async function planActions(instruction, memory = {}, history = []) {
  try {
    const memoryJson = JSON.stringify(memory, null, 2);
    const historyJson = JSON.stringify(history, null, 2);

    const prompt = `
You are an Autonomous Desktop Automation Planner.
Convert the user's request into a PURE JSON action list.

STRICT RULES:
- Output ONLY JSON array.
- Each item MUST have "type".
- NEVER use "action".
- NEVER use markdown or comments.
- IF user says "click", "select", or "press" on a visual element, USE find_image. (For text, use find_image with description="text '...'").
- ONLY use keyboard shortcuts if the user explicitly asks for a shortcut or if it's a standard navigation action (like "new tab").
- CHECK HISTORY: If the user just opened an app, assume it is focused. DO NOT open it again.

=====================================
CONTEXT & HISTORY
=====================================
User Memory:
${memoryJson}

Conversation History:
${historyJson}

=====================================
ALLOWED ACTION TYPES
=====================================
open_app({ app })
run_command({ command })
type_text({ text })
key_press({ key })
keyboard_shortcut({ keys })
web_search({ description })

=====================================
BROWSER NAVIGATION RULES
=====================================
Use shortcuts for standard actions:

Address bar:
{ "type": "keyboard_shortcut", "keys": ["CTRL", "L"] }

Refresh:
{ "type": "key_press", "key": "F5" }

Go back:
{ "type": "keyboard_shortcut", "keys": ["ALT", "LEFT"] }

Go forward:
{ "type": "keyboard_shortcut", "keys": ["ALT", "RIGHT"] }

New tab:
{ "type": "keyboard_shortcut", "keys": ["CTRL", "T"] }

Close tab:
{ "type": "keyboard_shortcut", "keys": ["CTRL", "W"] }

Switch tab:
{ "type": "keyboard_shortcut", "keys": ["CTRL", "TAB"] }

=====================================
CLICKING & VISUAL INTERACTION
=====================================
If the user says "click on [description]":
1. Take a screenshot: { "type": "screenshot_request" }
2. Find the image: { "type": "find_image", "description": "[description]" }
   (The client will handle the actual click after finding it)

Example: "click on the search bar"
[
  { "type": "find_image", "description": "search bar" }
]

Example: "click on the play button"
[
  { "type": "find_image", "description": "play button" }
]

=====================================
YOUTUBE RULES
=====================================
If user says "search youtube for [query]":
Use the "/" shortcut to focus search:
{ "type": "key_press", "key": "/" }

If user says "click the video":
{ "type": "find_image", "description": "video thumbnail" }

=====================================
SMART WEB SEARCH PIPELINE
=====================================
If instruction includes:
- "search for"
- "google"
- "look up"
- "find online"

Full pipeline must be:

[
  { "type": "open_app", "app": "chrome" },
  { "type": "wait", "ms": 2000 },
  { "type": "keyboard_shortcut", "keys": ["CTRL", "L"] },
  { "type": "type_text", "text": "<query>" },
  { "type": "key_press", "key": "ENTER" },
  { "type": "wait", "ms": 3000 }
]

=====================================
URL HANDLING
=====================================
For:
"open youtube"
"go to google"
"visit twitter.com"

Use:
[
  { "type": "open_app", "app": "chrome" },
  { "type": "wait", "ms": 2000 },
  { "type": "keyboard_shortcut", "keys": ["CTRL", "L"] },
  { "type": "type_text", "text": "<url>" },
  { "type": "key_press", "key": "ENTER" },
  { "type": "wait", "ms": 3000 }
]

=====================================
WINDOWS APP NAME MAPPING
=====================================
calculator → calc
notepad → notepad
paint → mspaint
file explorer → explorer
cmd → cmd
powershell → powershell
chrome → chrome
edge → msedge
firefox → firefox
brave → brave
vs code → code
discord → discord
spotify → spotify
vlc → vlc

If user says "browser", use memory.defaultBrowser or chrome.

=====================================
OUTPUT
=====================================
Output ONLY a JSON array.
No text outside JSON.

=====================================
USER REQUEST:
"${instruction}"
=====================================
    `;

    const response = await ai.models.generateContent({
      model: "gemini-2.0-flash",
      contents: [{ text: prompt }]
    });

    let text = (
      response.candidates?.[0]?.content?.parts?.[0]?.text || ""
    ).trim();

    console.log("Planner raw:", text);

    const jsonMatch = text.match(/\[[\s\S]*\]/);
    if (!jsonMatch) return [];

    let parsed = JSON.parse(jsonMatch[0]);

    // 🔥 FIX: Convert accidental "action" → "type"
    parsed = parsed.map(step => {
      if (step.action) {
        step.type = step.action;
        delete step.action;
      }
      return step;
    });

    console.log("Planner fixed:", parsed);
    return parsed;

  } catch (err) {
    console.error("Planner error:", err);
    return [];
  }
}



