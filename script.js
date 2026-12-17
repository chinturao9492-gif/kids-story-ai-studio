const API_URL = "https://script.google.com/macros/s/AKfycbyVX5sC-pK_ZSgPJ0KdEv1Lp0SwoKNDSR5Ftymt_6AjQrSONSfsXnhKJnOVxX2AQr2E/exec";

let scenes = [];
let currentScene = 0;
let animationTimer = null;
let musicAudio = null;
let uploadedImageUrl = null;

const $ = (id) => document.getElementById(id);

function setStatus(message) {
  $("status").textContent = message;
}

async function generateStory() {
  const story = $("story").value.trim();

  if (!story) {
    alert("ముందుగా తెలుగులో కథను రాయండి.");
    return;
  }

  const button = $("generateBtn");
  button.disabled = true;
  button.textContent = "⏳ AI కథను విశ్లేషిస్తోంది...";
  setStatus("Gemini AIకి కథ పంపిస్తున్నాం. కొద్దిసేపు వేచి ఉండండి...");

  try {
    const response = await fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        action: "analyzeStory",
        story: story,
        format: $("format").value
      })
    });

    const raw = await response.text();
    let result;
    console.log("API raw:", raw);

    try {
      result = JSON.parse(raw);
    } catch (_) {
      throw new Error("Backend నుంచి సరైన JSON రాలేదు. Apps Script deployment/access settings తనిఖీ చేయండి.");
    }

    if (!response.ok || result.success === false || result.error) {
      throw new Error(result.error || result.message || `API error: ${response.status}`);
    }

    const payload = result.data || result.result || result.output || result;
    const sceneData = Array.isArray(payload) ? payload : payload.scenes;

    if (!Array.isArray(sceneData) || !sceneData.length) {
      throw new Error("AI responseలో scenes కనిపించలేదు. Code.gs analyzeStory response format తనిఖీ చేయాలి.");
    }

    scenes = sceneData.map(item => {
      if (typeof item === "string") return item.trim();

      return String(
        item.text ||
        item.story ||
        item.description ||
        item.narration ||
        ""
      ).trim();
    }).filter(Boolean);

    if (!scenes.length) {
      throw new Error("AI scenes ఖాళీగా వచ్చాయి.");
    }

    currentScene = 0;
    renderScenes();
    showScene();

    setStatus(`Gemini AI ద్వారా ${scenes.length} scenes తయారయ్యాయి.`);

  } catch (error) {
    console.error("Story AI error:", error);
    setStatus(`AI Error: ${error.message}`);
    alert(`కథ తయారీలో సమస్య వచ్చింది: ${error.message}`);

  } finally {
    button.disabled = false;
    button.textContent = "✨ Generate Scenes with AI";
  }
}

function renderScenes() {
  const list = $("sceneList");
  list.replaceChildren();

  scenes.forEach((scene, index) => {
    const item = document.createElement("button");

    item.type = "button";
    item.className = "scene-item";
    item.textContent = `Scene ${index + 1}: ${scene}`;

    item.addEventListener("click", () => {
      currentScene = index;
      showScene();
    });

    list.appendChild(item);
  });
}

function showScene() {
  if (!scenes.length) return;

  $("sceneText").textContent = scenes[currentScene];

  $("sceneNumber").textContent =
    `${currentScene + 1} / ${scenes.length}`;

  $("editScene").value = scenes[currentScene];

  [...$("sceneList").children].forEach((item, index) => {
    item.classList.toggle("active", index === currentScene);
  });
}

function moveScene(direction) {
  if (!scenes.length) return;

  currentScene = Math.max(
    0,
    Math.min(scenes.length - 1, currentScene + direction)
  );

  showScene();
}

function saveScene() {
  if (!scenes.length) return;

  const updated = $("editScene").value.trim();

  if (!updated) {
    alert("Scene text cannot be empty.");
    return;
  }

  scenes[currentScene] = updated;

  renderScenes();
  showScene();

  setStatus("Scene updated.");
}

function stopPlayback() {
  if (animationTimer) {
    clearInterval(animationTimer);
  }

  animationTimer = null;

  if (musicAudio) {
    musicAudio.pause();
    musicAudio.currentTime = 0;
  }
}

function playStoryPreview() {
  if (!scenes.length) {
    alert("Generate scenes first.");
    return;
  }

  stopPlayback();

  currentScene = 0;
  showScene();

  const musicFile = $("music").files[0];

  if (musicFile) {
    musicAudio = new Audio(URL.createObjectURL(musicFile));
    musicAudio.loop = true;

    musicAudio.play().catch(() => {
      setStatus("Tap preview again to allow music playback.");
    });
  }

  animationTimer = setInterval(() => {
    if (currentScene < scenes.length - 1) {
      currentScene++;
      showScene();
    } else {
      stopPlayback();
      setStatus("Story preview finished.");
    }
  }, 4000);

  setStatus("Playing story preview.");
}

function playVoice() {
  if (!scenes.length) {
    alert("Generate scenes first.");
    return;
  }

  if (!("speechSynthesis" in window)) {
    alert("Speech synthesis is not supported.");
    return;
  }

  speechSynthesis.cancel();

  const utterance =
    new SpeechSynthesisUtterance(scenes[currentScene]);

  utterance.lang = "te-IN";
  utterance.rate = 0.9;

  utterance.pitch =
    $("voice").value === "female" ? 1.2 : 0.85;

  const voices = speechSynthesis.getVoices();

  const preferred = voices.find(v =>
    v.lang.startsWith("te") &&
    (
      $("voice").value === "female"
        ? /female|woman|samantha|zira/i.test(v.name)
        : /male|man|david|mark/i.test(v.name)
    )
  );

  if (preferred) {
    utterance.voice = preferred;
  }

  speechSynthesis.speak(utterance);
}

function setFormat() {
  $("screen").classList.toggle(
    "portrait",
    $("format").value === "portrait"
  );
}

function loadCharacterImage(event) {
  const file = event.target.files[0];

  if (!file) return;

  if (uploadedImageUrl) {
    URL.revokeObjectURL(uploadedImageUrl);
  }

  uploadedImageUrl = URL.createObjectURL(file);

  const img = document.createElement("img");

  img.src = uploadedImageUrl;
  img.alt = "Uploaded character";

  $("character").replaceChildren(img);
}

function exportVideo() {
  if (!scenes.length) {
    alert("Generate scenes first.");
    return;
  }

  const portrait = $("format").value === "portrait";

  const canvas = document.createElement("canvas");

  canvas.width = portrait ? 720 : 1280;
  canvas.height = portrait ? 1280 : 720;

  const ctx = canvas.getContext("2d");

  if (!canvas.captureStream || !window.MediaRecorder) {
    alert("Video recording is not supported in this browser.");
    return;
  }

  stopPlayback();

  const stream = canvas.captureStream(30);

  const mimeType =
    MediaRecorder.isTypeSupported("video/webm;codecs=vp9")
      ? "video/webm;codecs=vp9"
      : "video/webm";

  let recorder;

  try {
    recorder = new MediaRecorder(stream, { mimeType });
  } catch (error) {
    alert("Could not start video recording.");
    return;
  }

  const chunks = [];

  recorder.ondataavailable = event => {
    if (event.data && event.data.size) {
      chunks.push(event.data);
    }
  };

  recorder.onstop = () => {
    const blob = new Blob(chunks, {
      type: "video/webm"
    });

    const url = URL.createObjectURL(blob);

    const link = document.createElement("a");

    link.href = url;
    link.download = "kids-story-preview.webm";

    link.click();

    setTimeout(() => URL.revokeObjectURL(url), 30000);

    stream.getTracks().forEach(track => track.stop());

    setStatus("Preview exported as WebM.");
  };

  let index = 0;

  function drawFrame() {
    const gradient = ctx.createLinearGradient(
      0, 0, canvas.width, canvas.height
    );

    gradient.addColorStop(0, "#79c7ed");
    gradient.addColorStop(0.55, "#b7e8a1");
    gradient.addColorStop(1, "#f6d78b");

    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = "#26334a";
    ctx.textAlign = "center";

    ctx.font = `${Math.round(canvas.width * 0.12)}px Arial`;

    ctx.fillText(
      "🐰",
      canvas.width / 2,
      canvas.height * 0.43
    );

    ctx.font =
      `bold ${Math.round(canvas.width * 0.035)}px Arial`;

    wrapText(
      ctx,
      scenes[index],
      canvas.width / 2,
      canvas.height * 0.62,
      canvas.width * 0.82,
      Math.round(canvas.width * 0.05)
    );
  }

  function wrapText(context, text, x, y, maxWidth, lineHeight) {
    const words = text.split(/\s+/);

    let line = "";
    const lines = [];

    for (const word of words) {
      const test = line ? `${line} ${word}` : word;

      if (
        context.measureText(test).width > maxWidth &&
        line
      ) {
        lines.push(line);
        line = word;
      } else {
        line = test;
      }
    }

    if (line) {
      lines.push(line);
    }

    lines.slice(0, 5).forEach((item, i) => {
      context.fillText(item, x, y + i * lineHeight);
    });
  }

  drawFrame();

  recorder.start();

  setStatus("Recording preview video...");

  const sceneInterval = setInterval(() => {
    index++;

    if (index >= scenes.length) {
      clearInterval(sceneInterval);

      setTimeout(() => {
        if (recorder.state === "recording") {
          recorder.stop();
        }
      }, 500);

      return;
    }

    drawFrame();

  }, 4000);
}

$("generateBtn").addEventListener("click", generateStory);

$("previousBtn").addEventListener("click", () => {
  moveScene(-1);
});

$("nextBtn").addEventListener("click", () => {
  moveScene(1);
});

$("saveBtn").addEventListener("click", saveScene);

$("playBtn").addEventListener("click", playStoryPreview);

$("voiceBtn").addEventListener("click", playVoice);

$("exportBtn").addEventListener("click", exportVideo);

$("format").addEventListener("change", setFormat);

$("image").addEventListener("change", loadCharacterImage);
