import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

interface ThreeCanvasProps {
  modelGroup: THREE.Group | null;
}

export default function ThreeCanvas({ modelGroup }: ThreeCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const animationFrameRef = useRef<number | null>(null);

  useEffect(() => {
    if (!containerRef.current) return;

    // 1. Setup Scene
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0f172a'); // slate-900
    sceneRef.current = scene;

    // 2. Setup Camera
    const camera = new THREE.PerspectiveCamera(
      45,
      containerRef.current.clientWidth / containerRef.current.clientHeight,
      0.1,
      1000
    );
    // Position camera diagonally looking down at the model
    camera.position.set(0, -180, 180);
    cameraRef.current = camera;

    // 3. Setup Renderer
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setSize(containerRef.current.clientWidth, containerRef.current.clientHeight);
    renderer.setPixelRatio(window.devicePixelRatio);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    // Clear out any old canvas
    containerRef.current.innerHTML = '';
    containerRef.current.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    // 4. Setup Controls
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.05;
    controls.maxPolarAngle = Math.PI / 2 - 0.01; // don't go below ground
    controls.minDistance = 30;
    controls.maxDistance = 400;
    controlsRef.current = controls;

    // 5. Setup Lighting
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.4);
    scene.add(ambientLight);

    const dirLight1 = new THREE.DirectionalLight(0xffffff, 0.8);
    dirLight1.position.set(100, -100, 150);
    dirLight1.castShadow = true;
    dirLight1.shadow.mapSize.width = 1024;
    dirLight1.shadow.mapSize.height = 1024;
    dirLight1.shadow.camera.near = 0.5;
    dirLight1.shadow.camera.far = 500;
    const d = 150;
    dirLight1.shadow.camera.left = -d;
    dirLight1.shadow.camera.right = d;
    dirLight1.shadow.camera.top = d;
    dirLight1.shadow.camera.bottom = -d;
    scene.add(dirLight1);

    const dirLight2 = new THREE.DirectionalLight(0xa5f3fc, 0.4); // soft cyan fill
    dirLight2.position.set(-100, 100, 50);
    scene.add(dirLight2);

    // 6. Setup Helpers (Print Bed Visualizer)
    // 256mm x 256mm is the standard Bambu Lab X1C/P1S/A1 build plate size!
    const bedSize = 256;
    const gridHelper = new THREE.GridHelper(bedSize, 32, 0x475569, 0x334155);
    gridHelper.rotation.x = Math.PI / 2; // lie flat on X-Y plane
    scene.add(gridHelper);

    // Add a simple build plate frame
    const bedGeo = new THREE.PlaneGeometry(bedSize, bedSize);
    const bedMat = new THREE.MeshBasicMaterial({
      color: 0x1e293b,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const bedMesh = new THREE.Mesh(bedGeo, bedMat);
    bedMesh.position.z = -0.1; // slightly below grid to prevent z-fighting
    scene.add(bedMesh);

    // 7. Render Loop
    const animate = () => {
      animationFrameRef.current = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    // 8. Handle Resize
    const handleResize = () => {
      if (!containerRef.current || !rendererRef.current || !cameraRef.current) return;
      const width = containerRef.current.clientWidth;
      const height = containerRef.current.clientHeight;
      cameraRef.current.aspect = width / height;
      cameraRef.current.updateProjectionMatrix();
      rendererRef.current.setSize(width, height);
    };
    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('resize', handleResize);
      if (animationFrameRef.current) {
        cancelAnimationFrame(animationFrameRef.current);
      }
      renderer.dispose();
    };
  }, []);

  // Sync model group with scene
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;

    // Remove any previously added model group
    const existingGroup = scene.getObjectByName('ActiveModelGroup');
    if (existingGroup) {
      scene.remove(existingGroup);
    }

    if (modelGroup) {
      modelGroup.name = 'ActiveModelGroup';
      scene.add(modelGroup);

      // Adjust controls target and camera for better focus
      if (controlsRef.current && cameraRef.current) {
        const box = new THREE.Box3().setFromObject(modelGroup);
        const center = new THREE.Vector3();
        box.getCenter(center);

        controlsRef.current.target.copy(center);
        controlsRef.current.update();
      }
    }
  }, [modelGroup]);

  return (
    <div className="relative w-full h-full min-h-[450px]">
      <div ref={containerRef} className="w-full h-full rounded-xl overflow-hidden shadow-inner border border-slate-750" />
      <div className="absolute bottom-4 right-4 bg-slate-900/80 backdrop-blur-md px-3 py-1.5 rounded-md text-xs border border-slate-700 text-slate-300 pointer-events-none select-none flex flex-col gap-0.5">
        <span className="font-semibold text-slate-100 text-center">Bambu Bed Size View</span>
        <span>Grid: 256mm × 256mm</span>
        <span>Orbit: Left Mouse drag</span>
        <span>Pan: Right Mouse drag</span>
      </div>
    </div>
  );
}
