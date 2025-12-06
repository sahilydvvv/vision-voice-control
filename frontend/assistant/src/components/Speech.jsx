import axios from "axios";
import React from "react";

function Speech() {
  const [isListening, setIsListening] = React.useState(false);
  const isListeningRef = React.useRef(false); // Ref to track state inside closures
  const recognitionRef = React.useRef(null);

  // Silent audio to keep tab active (Silent MP3)
  const audioRef = React.useRef(new Audio("data:audio/mp3;base64,SUQzBAAAAAABAFRYWFgAAAASAAADbWFqb3JfYnJhbmQAbXA0MgBUWFhYAAAAEQAAA21pbm9yX3ZlcnNpb24AMABUWFhYAAAAHAAAA2NvbXBhdGlibGVfYnJhbmRzAGlzb21tcDQyAFRTU0UAAAADAAADbGF2ZjU4LjIwLjEwMAAAAAAAAAAAAAAA//uQZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWgAAAA0AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA//uQZAAABAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA//uQZAAABAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"));
  audioRef.current.loop = true;
  
  // Ref to track the restart timer
  const restartTimerRef = React.useRef(null);

  const toggleListening = () => {
    if (isListeningRef.current) {
      stopListening();
    } else {
      startListening();
    }
  };

  const startListening = () => {
    // Play silent audio to keep tab alive in background
    audioRef.current.play()
        .then(() => console.log("🔊 Silent audio playing (Background Mode Active)"))
        .catch(e => console.log("Audio play failed (Click 'Start' again if needed):", e));

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

    if (!SpeechRecognition) {
      console.error("SpeechRecognition not supported");
      return;
    }

    // Stop any existing instance or timer
    if (recognitionRef.current) recognitionRef.current.stop();
    if (restartTimerRef.current) clearTimeout(restartTimerRef.current);

    const recognition = new SpeechRecognition();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = "en-US";
    recognitionRef.current = recognition;

    // PROACTIVE RESTART: Force restart every 60 seconds to prevent timeout
    restartTimerRef.current = setTimeout(() => {
        if (isListeningRef.current) {
            console.log("⏰ Proactive restart (60s heartbeat)...");
            recognition.stop(); // This triggers onend, which restarts it
        }
    }, 60000);

    recognition.onstart = () => {
      console.log("🎤 Listening...");
      setIsListening(true);
      isListeningRef.current = true;
    };

    recognition.onerror = (event) => {
      if (event.error === "aborted") return;
      if (event.error === "no-speech") {
          console.log("...no speech detected (will restart)...");
          return; 
      }
      console.error("Speech recognition error:", event.error);
      
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        setIsListening(false);
        isListeningRef.current = false;
        recognitionRef.current = null;
        audioRef.current.pause();
        if (restartTimerRef.current) clearTimeout(restartTimerRef.current);
      }
    };

    recognition.onend = () => {
      // Clear the proactive timer
      if (restartTimerRef.current) clearTimeout(restartTimerRef.current);

      console.log("🛑 Recognition ended.");

      // ALWAYS restart if the user didn't manually stop it
      if (isListeningRef.current) {
        console.log("🔁 Restarting immediately...");
        try {
            startListening(); 
        } catch (e) {
            console.error("Restart error:", e);
            // Retry once more after a delay if immediate fail
            setTimeout(() => startListening(), 1000);
        }
      } else {
          audioRef.current.pause();
      }
    };

    recognition.onresult = (event) => {
      let finalTranscript = "";
      let interimTranscript = "";

      for (let i = event.resultIndex; i < event.results.length; ++i) {
        if (event.results[i].isFinal) {
          finalTranscript += event.results[i][0].transcript;
        } else {
          interimTranscript += event.results[i][0].transcript;
        }
      }

      if (interimTranscript) {
          console.log("👂 Hearing:", interimTranscript);
      }

      if (finalTranscript) {
          console.log("✅ Heard:", finalTranscript);

          // WAKE WORD CHECK: Only process if it contains "ok" or "okay"
          if (/\b(ok|okay)\b/i.test(finalTranscript)) {
              console.log("🚀 Wake word detected! Sending to backend...");
              axios.post("http://localhost:4000/speech", { transcript: finalTranscript })
                .then((res) => console.log("Backend response:", res.data))
                .catch((err) => console.error("Axios error:", err));
          } else {
              console.log("zzz Ignored (missing 'ok'/'okay')");
          }
      }
    };

    try {
        recognition.start();
    } catch (e) {
        console.error("Start error:", e);
    }
  };

  const stopListening = () => {
    console.log("🛑 Stopping...");
    setIsListening(false);
    isListeningRef.current = false;
    audioRef.current.pause();
    if (restartTimerRef.current) clearTimeout(restartTimerRef.current);
    
    if (recognitionRef.current) {
      recognitionRef.current.onend = null;
      recognitionRef.current.stop();
      recognitionRef.current = null;
    }
  };

  return (
    <div>
      <div style={{ marginBottom: "10px", fontWeight: "bold", color: isListening ? "green" : "red" }}>
        Status: {isListening ? "Listening..." : "Stopped"}
      </div>
      <button onClick={toggleListening}>
        {isListening ? "🛑 Stop Listening" : "🎤 Start Listening"}
      </button>
    </div>
  );
}

export default Speech;
