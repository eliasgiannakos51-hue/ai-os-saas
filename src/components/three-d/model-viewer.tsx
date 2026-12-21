"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Download, Film, Glasses, Pause, Play, RotateCcw } from "lucide-react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { STLExporter } from "three/examples/jsm/exporters/STLExporter.js";
import { USDZExporter } from "three/examples/jsm/exporters/USDZExporter.js";
import { VIDEO_BACKDROP, loopSeconds, modelBounds, motionAt, type Model3D, type Motion } from "@/lib/three-d/parts";
import { modelGroup } from "@/lib/three-d/mesh";

/**
 * THE MODEL, TO TURN AND KEEP (2026-12-19). three.js draws the parts with
 * soft light and a ground shadow; drag to turn, pinch or scroll to zoom.
 * The files are made here, from the same group: GLB (any 3D app, the
 * web), USDZ (opens in AR on an iPhone or iPad from Files or Messages),
 * STL (a 3D printer, in millimetres). Nothing is uploaded.
 */
export function ModelViewer({ model }: { model: Model3D }) {
  const t = useTranslations("dashboard.threeD.model");
  const hostRef = useRef<HTMLDivElement | null>(null);
  const groupRef = useRef<THREE.Group | null>(null);
  const resetRef = useRef<() => void>(() => undefined);
  const [busy, setBusy] = useState(false);
  const bounds = modelBounds(model);
  // MOTION, VIDEO AND VR (2026-12-21, the owner's list: 126/337 a 3D animation, 439 a VR space).
  const moves = model.parts.some((p) => p.motion);
  const [playing, setPlaying] = useState(true);
  const playingRef = useRef(true);
  const [recording, setRecording] = useState<number | null>(null);
  const recordRef = useRef<((onShare: (share: number) => void) => Promise<Blob | null>) | null>(null);
  const [vr, setVr] = useState<"unknown" | "yes" | "no">("unknown");
  const enterVrRef = useRef<() => void>(() => undefined);
  const [videoNote, setVideoNote] = useState("");

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.xr.enabled = true;
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    renderer.shadowMap.enabled = true;
    host.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    // A soft studio around the model, so metal reflects something rather than reading black.
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8a8a, 0.8));
    const sun = new THREE.DirectionalLight(0xffffff, 2.2);
    const span = Math.max(...bounds.size, 0.1);
    sun.position.set(span * 2, span * 4, span * 3);
    sun.castShadow = true;
    scene.add(sun);
    const group = modelGroup(model);
    groupRef.current = group;
    scene.add(group);
    const ground = new THREE.Mesh(new THREE.CircleGeometry(span * 1.6, 64), new THREE.ShadowMaterial({ opacity: 0.18 }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = bounds.min[1];
    ground.receiveShadow = true;
    scene.add(ground);
    const camera = new THREE.PerspectiveCamera(40, 1, span / 100, span * 50);
    const controls = new OrbitControls(camera, renderer.domElement);
    const centre = new THREE.Vector3((bounds.min[0] + bounds.max[0]) / 2, (bounds.min[1] + bounds.max[1]) / 2, (bounds.min[2] + bounds.max[2]) / 2);
    const reset = () => {
      camera.position.set(centre.x + span * 1.4, centre.y + span * 0.9, centre.z + span * 1.8);
      controls.target.copy(centre);
      controls.update();
    };
    resetRef.current = reset;
    reset();
    controls.enableDamping = true;
    const resize = () => {
      const w = host.clientWidth, h = host.clientHeight;
      renderer.setSize(w, h);
      camera.aspect = w / Math.max(1, h);
      camera.updateProjectionMatrix();
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(host);
    // Every moving part, with its resting pose (lib/three-d/mesh.ts) and the axis its motion turns about.
    const moving: { mesh: THREE.Object3D; motion: Motion; rotation: THREE.Euler; position: THREE.Vector3 }[] = [];
    group.traverse((o) => {
      const rest = o.userData.rest as { rotation: THREE.Euler; position: THREE.Vector3; motion?: Motion } | undefined;
      if (rest?.motion) moving.push({ mesh: o, motion: rest.motion, rotation: rest.rotation, position: rest.position });
    });
    const axisOf = { x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1) };
    const restQuat = new THREE.Quaternion();
    const turnQuat = new THREE.Quaternion();
    /** Every moving part where it is at `seconds` — the same path the gate reads (motionAt). */
    const pose = (seconds: number) => {
      for (const m of moving) {
        const { turn, lift } = motionAt(m.motion, seconds);
        restQuat.setFromEuler(m.rotation);
        // The turn is about the WORLD axis through the part's centre, so a wheel lying on its side still spins as asked.
        turnQuat.setFromAxisAngle(axisOf[m.motion.axis], turn);
        m.mesh.quaternion.copy(turnQuat.multiply(restQuat));
        m.mesh.position.copy(m.position);
        m.mesh.position[m.motion.axis] += lift;
      }
    };
    const clock = new THREE.Clock();
    let played = 0;
    let filming = false;
    renderer.setAnimationLoop(() => {
      const dt = clock.getDelta();
      if (!filming) {
        if (playingRef.current) played += dt;
        pose(played);
        controls.update();
        renderer.render(scene, camera);
      }
    });

    /*
     * THE VIDEO: the camera goes once round the model while the parts move,
     * drawn frame by frame at 30 a second whatever the screen can manage, and
     * the canvas recorded (MediaRecorder: MP4 where the browser makes it,
     * WebM otherwise). The loop ends where it began, so it plays on repeat.
     */
    recordRef.current = async (onShare) => {
      const types = ["video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9", "video/webm"];
      const type = typeof MediaRecorder === "undefined" ? undefined : types.find((x) => MediaRecorder.isTypeSupported(x));
      const canvas = renderer.domElement as HTMLCanvasElement & { captureStream?: (fps?: number) => MediaStream };
      if (!type || !canvas.captureStream) return null;
      const seconds = loopSeconds(model);
      const fps = 30;
      const stream = canvas.captureStream(0);
      const track = stream.getVideoTracks()[0] as MediaStreamTrack & { requestFrame?: () => void };
      const chunks: Blob[] = [];
      const recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 6_000_000 });
      recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      const done = new Promise<void>((r) => (recorder.onstop = () => r()));
      const start = camera.position.clone();
      const radius = Math.hypot(start.x - centre.x, start.z - centre.z);
      const angle0 = Math.atan2(start.z - centre.z, start.x - centre.x);
      filming = true;
      // The page's canvas is see-through; a video has no "through", and transparent reads as black.
      scene.background = new THREE.Color(VIDEO_BACKDROP);
      recorder.start();
      const began = performance.now();
      try {
        for (let f = 0; f <= seconds * fps; f++) {
          const s = f / fps;
          pose(s);
          const a = angle0 + (2 * Math.PI * s) / seconds;
          camera.position.set(centre.x + radius * Math.cos(a), start.y, centre.z + radius * Math.sin(a));
          camera.lookAt(centre);
          renderer.render(scene, camera);
          track.requestFrame?.();
          onShare(f / (seconds * fps));
          // The recorder stamps frames by the clock, so each waits for ITS moment (1/30 s apart from
          // the start), not 1/30 s after the last one finished drawing; a slow device's video runs long
          // rather than fast.
          await new Promise((r) => setTimeout(r, Math.max(0, began + ((f + 1) * 1000) / fps - performance.now())));
        }
      } finally {
        recorder.stop();
        await done;
        stream.getTracks().forEach((x) => x.stop());
        scene.background = null;
        camera.position.copy(start);
        controls.target.copy(centre);
        controls.update();
        filming = false;
      }
      return new Blob(chunks, { type: type.split(";")[0] });
    };

    /*
     * VR: a headset's browser (Quest, Vision Pro, Pico) offers an immersive
     * session; a phone or a laptop says no and the button stays away. A
     * small object is put 1.2 m in front at table height; a room or a
     * building stays where it is, with the person standing in it.
     */
    const xr = (navigator as Navigator & { xr?: { isSessionSupported: (m: string) => Promise<boolean>; requestSession: (m: string, o?: object) => Promise<XRSession> } }).xr;
    let session: XRSession | null = null;
    if (xr) void xr.isSessionSupported("immersive-vr").then((ok) => setVr(ok ? "yes" : "no")).catch(() => setVr("no"));
    else setVr("no");
    enterVrRef.current = () => {
      if (!xr || session) return;
      void xr.requestSession("immersive-vr", { optionalFeatures: ["local-floor"] }).then(async (s) => {
        session = s;
        const small = span < 2.5;
        const before = group.position.clone();
        if (small) group.position.set(-centre.x, 0.75 - bounds.min[1], -1.2 - centre.z);
        renderer.xr.setReferenceSpaceType("local-floor");
        await renderer.xr.setSession(s);
        s.addEventListener("end", () => {
          session = null;
          group.position.copy(before);
        });
      });
    };

    return () => {
      renderer.setAnimationLoop(null);
      void session?.end();
      observer.disconnect();
      controls.dispose();
      group.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          (o.material as THREE.MeshStandardMaterial).map?.dispose();
          (o.material as THREE.Material).dispose();
        }
      });
      scene.environment?.dispose();
      pmrem.dispose();
      renderer.dispose();
      host.removeChild(renderer.domElement);
    };
    // The model is the scene; the bounds come from it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model]);

  function save(blob: Blob, ext: string) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${model.title.replace(/[^\p{L}\p{N} _-]+/gu, "").trim() || "model"}.${ext}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  async function film() {
    if (!recordRef.current || recording !== null) return;
    setRecording(0);
    setVideoNote("");
    try {
      const blob = await recordRef.current((share) => setRecording(share));
      if (!blob || blob.size === 0) setVideoNote(t("videoUnsupported"));
      else save(blob, blob.type === "video/mp4" ? "mp4" : "webm");
    } finally {
      setRecording(null);
    }
  }

  async function download(format: "glb" | "usdz" | "stl") {
    const group = groupRef.current;
    if (!group) return;
    setBusy(true);
    try {
      if (format === "glb") {
        const out = await new GLTFExporter().parseAsync(group, { binary: true });
        save(new Blob([out as ArrayBuffer], { type: "model/gltf-binary" }), "glb");
      } else if (format === "usdz") {
        const out = await new USDZExporter().parseAsync(group);
        save(new Blob([out], { type: "model/vnd.usdz+zip" }), "usdz");
      } else {
        // A printer works in millimetres.
        const mm = group.clone();
        mm.scale.setScalar(1000);
        mm.updateMatrixWorld(true);
        const out = new STLExporter().parse(mm, { binary: true }) as DataView;
        save(new Blob([out.buffer as ArrayBuffer], { type: "model/stl" }), "stl");
      }
    } finally {
      setBusy(false);
    }
  }

  const cm = (m: number) => Math.round(m * 100);
  return (
    <div className="flex h-full min-h-0 flex-col gap-3" data-testid="threeD-model">
      <div ref={hostRef} className="min-h-[320px] flex-1 touch-none rounded-item bg-panel-hover" data-testid="threeD-canvas" aria-label={model.title} />
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => resetRef.current()} className="chip-link min-h-[44px] gap-1.5 text-xs" aria-label={t("reset")}>
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          {t("reset")}
        </button>
        {moves ? (
          <button
            type="button"
            onClick={() => {
              playingRef.current = !playing;
              setPlaying(!playing);
            }}
            className="chip-link min-h-[44px] gap-1.5 text-xs"
            data-testid="threeD-play"
          >
            {playing ? <Pause className="h-3.5 w-3.5" aria-hidden="true" /> : <Play className="h-3.5 w-3.5" aria-hidden="true" />}
            {playing ? t("pause") : t("play")}
          </button>
        ) : null}
        <button type="button" disabled={busy || recording !== null} onClick={() => void film()} className="chip-link min-h-[44px] gap-1.5 text-xs" data-testid="threeD-video">
          <Film className="h-3.5 w-3.5" aria-hidden="true" />
          {recording !== null ? t("filming", { share: Math.round(recording * 100) }) : t("video")}
        </button>
        {vr === "yes" ? (
          <button type="button" onClick={() => enterVrRef.current()} className="chip-link min-h-[44px] gap-1.5 text-xs" data-testid="threeD-vr">
            <Glasses className="h-3.5 w-3.5" aria-hidden="true" />
            {t("vr")}
          </button>
        ) : null}
        {(["glb", "usdz", "stl"] as const).map((f) => (
          <button key={f} type="button" disabled={busy} onClick={() => void download(f)} className="chip-link min-h-[44px] gap-1.5 text-xs" data-testid={`threeD-export-${f}`}>
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            {f.toUpperCase()}
          </button>
        ))}
        <span className="text-xs text-muted" data-testid="threeD-size">
          {t("size", { w: cm(bounds.size[0]), h: cm(bounds.size[1]), d: cm(bounds.size[2]), parts: model.parts.length })}
        </span>
      </div>
      {videoNote ? <p className="text-xs text-foreground" role="status">{videoNote}</p> : null}
      <p className="text-[11px] text-muted">{t("note")}</p>
      <p className="text-[11px] text-muted" data-testid="threeD-motion-note">{vr === "yes" ? t("vrReady") : t("vrNote")} {t("motionNote")}</p>
    </div>
  );
}
