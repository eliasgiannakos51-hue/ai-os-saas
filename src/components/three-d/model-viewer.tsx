"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Download, RotateCcw } from "lucide-react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { STLExporter } from "three/examples/jsm/exporters/STLExporter.js";
import { USDZExporter } from "three/examples/jsm/exporters/USDZExporter.js";
import { modelBounds, type Model3D } from "@/lib/three-d/parts";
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

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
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
    let raf = 0;
    const loop = () => {
      controls.update();
      renderer.render(scene, camera);
      raf = requestAnimationFrame(loop);
    };
    loop();
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      controls.dispose();
      group.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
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
      <p className="text-[11px] text-muted">{t("note")}</p>
    </div>
  );
}
