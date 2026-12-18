
import * as THREE from "three";
import { FBXLoader } from
 "./vendor/three/jsm/loaders/FBXLoader.js";

import { FilesetResolver, PoseLandmarker } from
 "./vendor/mediapipe/vision_bundle.mjs";

const $ = id => document.getElementById(id);

const canvas = $("view");
const video = $("video");
const status = $("status");
const log = $("log");

let scene, camera, renderer, character;
let mixer = null;
let poseModel = null;
let skeletonVisible = true;
let animationFrames = [];
let currentPose = null;
let bones = {};
let isAnalyzing = false;
let videoURL = null;
let characterURL = null;
let clock = new THREE.Clock();

function message(text) {
 log.textContent = text;
}

function init3D() {
 scene = new THREE.Scene();
 scene.background = new THREE.Color(0x090d14);

 camera = new THREE.PerspectiveCamera(
  45, canvas.clientWidth / canvas.clientHeight, 0.1, 1000
 );
 camera.position.set(0, 1.7, 5);

 renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  powerPreference: "high-performance"
 });

 renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
 renderer.setSize(canvas.clientWidth, canvas.clientHeight);

 scene.add(new THREE.HemisphereLight(0xffffff, 0x27334a, 2));

 const light = new THREE.DirectionalLight(0xffffff, 3);
 light.position.set(3, 5, 4);
 scene.add(light);

 const grid = new THREE.GridHelper(20, 40, 0x36506e, 0x1c293a);
 scene.add(grid);

 animate();
}

function resize() {
 const w = canvas.clientWidth;
 const h = canvas.clientHeight;
 if (!w || !h) return;

 camera.aspect = w / h;
 camera.updateProjectionMatrix();
 renderer.setSize(w, h, false);
}

window.addEventListener("resize", resize);

function animate() {
 requestAnimationFrame(animate);

 const dt = Math.min(clock.getDelta(), 0.05);

 if (mixer) mixer.update(dt);

 if (character && currentPose) {
  applyPose(currentPose);
 }

 renderer.render(scene, camera);
}

function collectBones(root) {
 bones = {};

 root.traverse(obj => {
  if (!obj.isBone) return;

  const n = obj.name.toLowerCase().replace(/[^a-z0-9]/g, "");

  const aliases = {
   hips: ["hips", "pelvis", "root"],
   spine: ["spine", "spine1", "chest"],
   head: ["head", "neck"],
   leftArm: ["leftarm", "upperarml", "leftupperarm"],
   leftForearm: ["leftforearm", "lowerarml", "leftlowerarm"],
   rightArm: ["rightarm", "upperarmr", "rightupperarm"],
   rightForearm: ["rightforearm", "lowerarmr", "rightlowerarm"],
   leftThigh: ["leftupleg", "thighl", "leftupperleg"],
   leftLeg: ["leftleg", "calfl", "leftlowerleg"],
   rightThigh: ["rightupleg", "thighr", "rightupperleg"],
   rightLeg: ["rightleg", "calfr", "rightlowerleg"]
  };

  for (const key in aliases) {
   if (aliases[key].some(a => n === a || n.includes(a))) {
    bones[key] = obj;
   }
  }
 });
}

async function loadFBX(file) {
 if (!file) return;

 message("FBX karakter yükleniyor...");

 if (character) {
  scene.remove(character);
  character = null;
 }

 if (characterURL) URL.revokeObjectURL(characterURL);
 characterURL = URL.createObjectURL(file);

 const loader = new FBXLoader();

 try {
  character = await loader.loadAsync(characterURL);

  character.traverse(obj => {
   if (obj.isMesh) {
    obj.frustumCulled = false;
    if (obj.material) {
     const mats = Array.isArray(obj.material)
      ? obj.material : [obj.material];

     mats.forEach(m => {
      m.side = THREE.DoubleSide;
      m.needsUpdate = true;
     });
    }
   }
  });

  const box = new THREE.Box3().setFromObject(character);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());

  const maxDim = Math.max(size.x, size.y, size.z);

  if (maxDim > 0) {
   character.scale.setScalar(2 / maxDim);
  }

  character.position.sub(center.multiplyScalar(2 / maxDim));
  scene.add(character);

  collectBones(character);

  mixer = new THREE.AnimationMixer(character);

  if (character.animations.length) {
   mixer.clipAction(character.animations[0]).play();
  }

  $("empty").style.display = "none";
  $("analyze").disabled = false;
  $("export").disabled = false;

  message(
   "FBX yüklendi. Bulunan iskelet kemiği: " +
   Object.keys(bones).length
  );

 } catch (error) {
  console.error(error);
  message("FBX yüklenemedi: " + error.message);
 }
}

async function loadVideo(file) {
 if (!file) return;

 if (videoURL) URL.revokeObjectURL(videoURL);

 videoURL = URL.createObjectURL(file);
 video.src = videoURL;
 video.style.display = "block";

 await new Promise((resolve, reject) => {
  video.onloadedmetadata = resolve;
  video.onerror = reject;
 });

 $("duration").textContent =
  "Süre: " + video.duration.toFixed(1) + " sn";

 $("analyze").disabled = !character;

 message("Video yüklendi. Analize hazır.");
}

async function initPose() {
 if (poseModel) return;

 message("Çevrimdışı yapay zekâ modeli açılıyor...");

 const base = "https://appassets.androidplatform.net/assets/vendor/mediapipe/";

 const vision = await FilesetResolver.forVisionTasks(
  base + "wasm"
 );

 poseModel = await PoseLandmarker.createFromOptions(vision, {
  baseOptions: {
   modelAssetPath: base + "pose_landmarker_lite.task",
   delegate: "CPU"
  },
  runningMode: "VIDEO",
  numPoses: 1
 });
}

const connections = [
 [11,12],
 [11,13],[13,15],
 [12,14],[14,16],
 [11,23],[12,24],
 [23,24],
 [23,25],[25,27],
 [24,26],[26,28],
 [27,29],[29,31],
 [28,30],[30,32]
];

function drawSkeleton(points) {
 const c = $("skeleton");
 const ctx = c.getContext("2d");

 const w = c.clientWidth;
 const h = c.clientHeight;

 if (c.width !== w * devicePixelRatio ||
     c.height !== h * devicePixelRatio) {
  c.width = w * devicePixelRatio;
  c.height = h * devicePixelRatio;
 }

 ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
 ctx.clearRect(0, 0, w, h);

 if (!points || !skeletonVisible) return;

 ctx.lineWidth = 3;
 ctx.strokeStyle = "#32d6ff";

 for (const [a,b] of connections) {
  if (!points[a] || !points[b]) continue;

  ctx.beginPath();
  ctx.moveTo(points[a].x * w, points[a].y * h);
  ctx.lineTo(points[b].x * w, points[b].y * h);
  ctx.stroke();
 }

 ctx.fillStyle = "#ffffff";

 points.forEach(p => {
  if (p.visibility !== undefined && p.visibility < 0.4) return;

  ctx.beginPath();
  ctx.arc(p.x * w, p.y * h, 3, 0, Math.PI * 2);
  ctx.fill();
 });
}

async function analyzeVideo() {
 if (!character || !video.src) {
  message("Önce FBX ve video yükle.");
  return;
 }

 if (isAnalyzing) return;

 isAnalyzing = true;
 $("analyze").disabled = true;
 animationFrames = [];

 try {
  await initPose();

  video.pause();
  video.currentTime = 0;

  await new Promise(resolve => {
   video.onseeked = resolve;
   if (video.currentTime === 0) resolve();
  });

  const fps = 15;
  const total = Math.max(1, Math.ceil(video.duration * fps));

  message("Video kareleri analiz ediliyor...");

  for (let i = 0; i < total; i++) {
   const t = Math.min(i / fps, video.duration);

   await new Promise(resolve => {
    const done = () => {
     video.removeEventListener("seeked", done);
     resolve();
    };

    video.addEventListener("seeked", done, { once: true });
    video.currentTime = t;

    if (Math.abs(video.currentTime - t) < 0.001) resolve();
   });

   const result = poseModel.detectForVideo(
    video,
    Math.round(t * 1000) + 1
   );

   const points = result.worldLandmarks?.[0] ||
                  result.landmarks?.[0];

   if (points) {
    const saved = points.map(p => ({
     x: p.x,
     y: p.y,
     z: p.z,
     visibility: p.visibility ?? 1
    }));

    animationFrames.push({
     time: t,
     points: saved
    });

    currentPose = saved;
    drawSkeleton(saved);
   }

   $("bar").style.width =
    ((i + 1) / total * 100) + "%";

   $("frames").textContent =
    "Kare: " + (i + 1) + "/" + total;

   $("points").textContent =
    "Eklem: " + (points ? points.length : 0);
  }

  message(
   "Analiz tamamlandı. Algılanan poz kareleri: " +
   animationFrames.length
  );

  $("play").disabled = animationFrames.length === 0;

 } catch (error) {
  console.error(error);
  message("Analiz hatası: " + error.message);
 } finally {
  isAnalyzing = false;
  $("analyze").disabled = false;
 }
}

const boneMap = [
 ["leftArm",11,13],
 ["leftForearm",13,15],
 ["rightArm",12,14],
 ["rightForearm",14,16],
 ["leftThigh",23,25],
 ["leftLeg",25,27],
 ["rightThigh",24,26],
 ["rightLeg",26,28],
 ["spine",23,11],
 ["head",11,0]
];

function applyPose(points) {
 if (!points || !character) return;

 for (const [name, a, b] of boneMap) {
  const bone = bones[name];

  if (!bone || !points[a] || !points[b]) continue;

  if (points[a].visibility < 0.35 ||
      points[b].visibility < 0.35) continue;

  const direction = new THREE.Vector3(
   points[b].x - points[a].x,
   -(points[b].y - points[a].y),
   points[b].z - points[a].z
  );

  if (direction.lengthSq() < 0.0001) continue;

  direction.normalize();

  bone.quaternion.setFromUnitVectors(
   new THREE.Vector3(0, 1, 0),
   direction
  );
 }
}

let playbackStart = 0;
let playbackIndex = 0;

function playAnimation() {
 if (!animationFrames.length) return;

 playbackStart = performance.now();
 playbackIndex = 0;

 video.currentTime = 0;
 video.play().catch(() => {});

 function tick() {
  if (video.paused || playbackIndex >= animationFrames.length) return;

  const t = video.currentTime;

  while (
   playbackIndex + 1 < animationFrames.length &&
   animationFrames[playbackIndex + 1].time <= t
  ) {
   playbackIndex++;
  }

  const frame = animationFrames[playbackIndex];

  if (frame) {
   currentPose = frame.points;
   drawSkeleton(frame.points);
  }

  requestAnimationFrame(tick);
 }

 requestAnimationFrame(tick);
}

function exportMotion() {
 if (!animationFrames.length) return;

 const blob = new Blob(
  [JSON.stringify({
   application: "Povido3D",
   format: "pose-landmarks-v1",
   fps: 15,
   frames: animationFrames
  })],
  {type: "application/json"}
 );

 const url = URL.createObjectURL(blob);
 const a = document.createElement("a");

 a.href = url;
 a.download = "povido3d-motion.json";
 a.click();

 URL.revokeObjectURL(url);
}

$("fbxFile").addEventListener("change", e =>
 loadFBX(e.target.files[0])
);

$("videoFile").addEventListener("change", e =>
 loadVideo(e.target.files[0])
);

$("analyze").addEventListener("click", analyzeVideo);
$("play").addEventListener("click", playAnimation);
$("export").addEventListener("click", exportMotion);

$("stop").addEventListener("click", () => {
 video.pause();
 currentPose = null;
 message("Oynatma durduruldu.");
});

$("reset").addEventListener("click", () => {
 camera.position.set(0, 1.7, 5);
 camera.lookAt(0, 0, 0);
});

$("wire").addEventListener("click", () => {
 skeletonVisible = !skeletonVisible;
 if (!skeletonVisible) {
  const ctx = $("skeleton").getContext("2d");
  ctx.clearRect(0,0,$("skeleton").width,$("skeleton").height);
 }
});

init3D();

status.textContent = "● ÇEVRİMDIŞI MOTOR HAZIR";
message("Povido3D hazır. FBX karakterini yükleyebilirsin.");
   
