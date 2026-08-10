import { useState, useEffect, useRef } from 'react';
import * as THREE from 'three';
import {
  Upload,
  Download,
  Palette,
  Box,
  Sparkles,
  RefreshCw,
  Sliders,
  HelpCircle,
  Eye,
  Check,
  X
} from 'lucide-react';
import {
  quantizeColors,
  ColorSpec,
  ImageSettings,
  hexToRgb,
  getExcludedPixels,
  postProcessAssignments,
  getOutlineMask
} from './utils/imageProcessor';
import { generate3DModelGroup } from './utils/threeConverter';
import { exportToBinarySTL, exportToMultiPart3MF } from './utils/exporters';
import ThreeCanvas from './components/ThreeCanvas';

const DEFAULT_SETTINGS: ImageSettings = {
  numColors: 4,
  thickness: 2.4,
  layerHeight: 0.2,
  puzzleMode: true,
  resolution: 1024, // High (1024px) is the default/recommended resolution
  widthMM: 100,
  heightMM: 100,
  aspectRatioLock: true,
  smartBackgroundRemoval: true,
  noiseThreshold: 10, // default 10 contiguous pixels
  edgeSmoothing: 1.0, // default 1.0px Douglas-Peucker tolerance
  outlineEnabled: false, // color boundary outline off by default
  outlineWidthMM: 0.8, // 0.8mm default setting (two standard 0.4mm passes)
  outlineColor: '#000000', // black default outline color
  keyringEnabled: false,
  keyringDiameter: 4.0,
  keyringX: 0,
  keyringY: 45, // Default placed near top edge
  colorMergeThreshold: 12, // Default Delta E threshold of 12
};

// Quick preset palettes for user inspiration
const PRESET_OVERRIDE_COLORS = [
  '#ef4444', '#f97316', '#f59e0b', '#10b981',
  '#06b6d4', '#3b82f6', '#6366f1', '#8b5cf6',
  '#ec4899', '#1e293b', '#f8fafc', '#78716c'
];

function sanitizeFilename(name: string): string {
  if (!name) return 'my_3d_model';
  // Strip extension
  const baseName = name.replace(/\.[^/.]+$/, "");
  // Replace non-alphanumeric with underscores
  const sanitized = baseName.replace(/[^a-zA-Z0-9_]/g, '_');
  // Collapse multiple underscores
  const collapsed = sanitized.replace(/_+/g, '_');
  // Trim underscores from ends
  const trimmed = collapsed.replace(/^_+|_+$/g, '');
  return trimmed || 'my_3d_model';
}

export default function App() {
  const [settings, setSettings] = useState<ImageSettings>(DEFAULT_SETTINGS);
  const [colors, setColors] = useState<ColorSpec[]>([]);
  const [originalImage, setOriginalImage] = useState<HTMLImageElement | null>(null);
  const [imageWidth, setImageWidth] = useState<number>(0);
  const [imageHeight, setImageHeight] = useState<number>(0);
  const [rawAssignments, setRawAssignments] = useState<number[]>([]);
  const [assignments, setAssignments] = useState<number[]>([]);
  const [fileName, setFileName] = useState<string>('my_3d_model');

  // Keyring drag interaction state
  const [isDraggingKeyring, setIsDraggingKeyring] = useState<boolean>(false);

  // Three.js model representation
  const [modelGroup, setModelGroup] = useState<THREE.Group | null>(null);
  const [modelMeshes, setModelMeshes] = useState<{ mesh: THREE.Mesh; hex: string; name: string }[]>([]);

  // UI States
  const [loading, setLoading] = useState<boolean>(false);
  const [loadingMessage, setLoadingMessage] = useState<string>('');
  const [activeTab, setActiveTab] = useState<'3d' | '2d'>('3d');
  const [editingSwatchIndex, setEditingSwatchIndex] = useState<number | null>(null);
  const [dragActive, setDragActive] = useState<boolean>(false);
  const [isPostProcessingOpen, setIsPostProcessingOpen] = useState<boolean>(true);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const quantizedCanvasRef = useRef<HTMLCanvasElement>(null);

  // 1. Generate standard/beautiful default image on mount so the app starts in a working state!
  useEffect(() => {
    generateDefaultSample();
  }, []);

  const generateDefaultSample = () => {
    setLoading(true);
    setLoadingMessage('Initializing colorful sample image...');

    // Create an in-memory canvas to draw a beautiful test pattern
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');

    if (ctx) {
      // Background gradient
      const bgGrad = ctx.createLinearGradient(0, 0, 256, 256);
      bgGrad.addColorStop(0, '#0f172a'); // deep dark slate
      bgGrad.addColorStop(1, '#1e1b4b'); // deep indigo
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, 256, 256);

      // Draw a colorful glowing star / retro shape in the center
      const cx = 128;
      const cy = 128;

      // Outer ring
      ctx.beginPath();
      ctx.arc(cx, cy, 80, 0, Math.PI * 2);
      ctx.fillStyle = '#ef4444'; // Red
      ctx.fill();

      // Middle polygon (hexagon)
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const angle = (i * Math.PI) / 3;
        const r = 55;
        const x = cx + r * Math.cos(angle);
        const y = cy + r * Math.sin(angle);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fillStyle = '#f59e0b'; // Amber
      ctx.fill();

      // Inner star
      ctx.beginPath();
      const points = 5;
      const outerRadius = 35;
      const innerRadius = 15;
      let rot = (Math.PI / 2) * 3;
      let x = cx;
      let y = cy;
      const step = Math.PI / points;

      ctx.moveTo(cx, cy - outerRadius);
      for (let i = 0; i < points; i++) {
        x = cx + Math.cos(rot) * outerRadius;
        y = cy + Math.sin(rot) * outerRadius;
        ctx.lineTo(x, y);
        rot += step;

        x = cx + Math.cos(rot) * innerRadius;
        y = cy + Math.sin(rot) * innerRadius;
        ctx.lineTo(x, y);
        rot += step;
      }
      ctx.closePath();
      ctx.fillStyle = '#06b6d4'; // Cyan
      ctx.fill();

      // Core dot
      ctx.beginPath();
      ctx.arc(cx, cy, 8, 0, Math.PI * 2);
      ctx.fillStyle = '#f8fafc'; // White
      ctx.fill();
    }

    const img = new Image();
    img.onload = () => {
      setOriginalImage(img);
      processImage(img, DEFAULT_SETTINGS, true);
    };
    img.src = canvas.toDataURL();
  };

  // 2. High-performance Image Quantization processing
  const processImage = async (
    img: HTMLImageElement,
    currentSettings: ImageSettings,
    resetDimensions: boolean = false
  ) => {
    setLoading(true);
    setLoadingMessage('Downscaling & segmenting image colors...');

    // Wait a brief tick to let loader UI render
    await new Promise((resolve) => setTimeout(resolve, 50));

    try {
      const canvas = document.createElement('canvas');

      // Rescale maintaining aspect ratio
      let w = img.width;
      let h = img.height;
      const maxDim = currentSettings.resolution;

      if (w > maxDim || h > maxDim) {
        if (w > h) {
          h = Math.round((h * maxDim) / w);
          w = maxDim;
        } else {
          w = Math.round((w * maxDim) / h);
          h = maxDim;
        }
      }

      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Could not get 2D canvas context');

      ctx.drawImage(img, 0, 0, w, h);
      setImageWidth(w);
      setImageHeight(h);

      const imgData = ctx.getImageData(0, 0, w, h);

      // Perform K-Means Color Quantization
      const { colors: detectedColors, assignments: pixelAssignments } = quantizeColors(
        imgData.data,
        currentSettings.numColors,
        currentSettings.colorMergeThreshold
      );

      setRawAssignments(pixelAssignments);
      setColors(detectedColors.map((hex) => ({ hex, active: true })));
      setEditingSwatchIndex(null);

      if (resetDimensions) {
        let defaultWidthMM = 100;
        let defaultHeightMM = 100;
        if (img.width > img.height) {
          defaultHeightMM = Math.round((img.height * 100.0 / img.width) * 10) / 10;
        } else {
          defaultWidthMM = Math.round((img.width * 100.0 / img.height) * 10) / 10;
        }
        setSettings((prev) => ({
          ...prev,
          widthMM: defaultWidthMM,
          heightMM: defaultHeightMM,
        }));
      }
    } catch (err) {
      console.error(err);
      alert('Error processing image. Please try another file.');
    } finally {
      setLoading(false);
    }
  };

  const handleWidthChange = (val: number) => {
    const clampedWidth = Math.max(10, Math.min(300, val));
    if (settings.aspectRatioLock) {
      const imgRatio = originalImage ? (originalImage.width / originalImage.height) : 1.0;
      const proportionalHeight = Math.round((clampedWidth / imgRatio) * 10) / 10;
      const clampedHeight = Math.max(10, Math.min(300, proportionalHeight));
      setSettings(prev => ({
        ...prev,
        widthMM: clampedWidth,
        heightMM: clampedHeight,
      }));
    } else {
      setSettings(prev => ({
        ...prev,
        widthMM: clampedWidth,
      }));
    }
  };

  const handleHeightChange = (val: number) => {
    const clampedHeight = Math.max(10, Math.min(300, val));
    if (settings.aspectRatioLock) {
      const imgRatio = originalImage ? (originalImage.width / originalImage.height) : 1.0;
      const proportionalWidth = Math.round((clampedHeight * imgRatio) * 10) / 10;
      const clampedWidth = Math.max(10, Math.min(300, proportionalWidth));
      setSettings(prev => ({
        ...prev,
        widthMM: clampedWidth,
        heightMM: clampedHeight,
      }));
    } else {
      setSettings(prev => ({
        ...prev,
        heightMM: clampedHeight,
      }));
    }
  };

  // 2.5 Apply post-processing algorithms whenever raw assignments, noise threshold, width or height change
  useEffect(() => {
    if (rawAssignments.length === 0 || imageWidth === 0 || imageHeight === 0) {
      setAssignments([]);
      return;
    }
    const processed = postProcessAssignments(
      rawAssignments,
      imageWidth,
      imageHeight,
      settings.noiseThreshold
    );
    setAssignments(processed);
  }, [rawAssignments, imageWidth, imageHeight, settings.noiseThreshold]);

  // Drag and drop interaction on 2D preview canvas
  const handleCanvasInteraction = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>, endDragging = false) => {
    if (!settings.keyringEnabled || assignments.length === 0 || imageWidth === 0 || imageHeight === 0) return;
    const canvas = quantizedCanvasRef.current;
    if (!canvas) return;

    const rect = canvas.getBoundingClientRect();
    let clientX = 0;
    let clientY = 0;

    if ('touches' in e) {
      if (e.touches.length === 0) return;
      clientX = e.touches[0].clientX;
      clientY = e.touches[0].clientY;
    } else {
      clientX = e.clientX;
      clientY = e.clientY;
    }

    const clickX = clientX - rect.left;
    const clickY = clientY - rect.top;

    // Convert to relative coordinate (0 to 1)
    const normX = clickX / rect.width;
    const normY = clickY / rect.height;

    // Convert normalized coordinates to millimeter coordinates (centered)
    const keyringX = Math.round(((normX - 0.5) * settings.widthMM) * 10) / 10;
    const keyringY = Math.round(((0.5 - normY) * settings.heightMM) * 10) / 10;

    // Extend range slightly beyond model's bounding box as requested (+/- Width/2 + 15mm, Height/2 + 15mm)
    const limitX = settings.widthMM / 2 + 15;
    const limitY = settings.heightMM / 2 + 15;
    const clampedX = Math.max(-limitX, Math.min(limitX, keyringX));
    const clampedY = Math.max(-limitY, Math.min(limitY, keyringY));

    setSettings(prev => ({
      ...prev,
      keyringX: clampedX,
      keyringY: clampedY
    }));

    if (endDragging) {
      setIsDraggingKeyring(false);
    }
  };

  // 3. Render the quantized 2D canvas preview
  useEffect(() => {
    if (assignments.length === 0 || colors.length === 0 || imageWidth === 0 || imageHeight === 0) return;

    const canvas = quantizedCanvasRef.current;
    if (!canvas) return;

    canvas.width = imageWidth;
    canvas.height = imageHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const imgData = ctx.createImageData(imageWidth, imageHeight);
    const data = imgData.data;

    const excluded = getExcludedPixels(assignments, colors, imageWidth, imageHeight, settings.smartBackgroundRemoval);
    const outlineMask = settings.outlineEnabled
      ? getOutlineMask(assignments, colors, imageWidth, imageHeight, settings)
      : null;

    const outlineRgb = settings.outlineEnabled ? hexToRgb(settings.outlineColor) : { r: 0, g: 0, b: 0 };

    for (let i = 0; i < assignments.length; i++) {
      if (outlineMask && outlineMask[i] === 1) {
        data[i * 4] = outlineRgb.r;
        data[i * 4 + 1] = outlineRgb.g;
        data[i * 4 + 2] = outlineRgb.b;
        data[i * 4 + 3] = 255;
      } else {
        const colorIdx = assignments[i];
        const colorSpec = colors[colorIdx];

        if (colorSpec && excluded[i] === 0) {
          const rgb = hexToRgb(colorSpec.hex);
          data[i * 4] = rgb.r;
          data[i * 4 + 1] = rgb.g;
          data[i * 4 + 2] = rgb.b;
          data[i * 4 + 3] = 255;
        } else {
          // Transparent / Empty space if color is toggled off or excluded via flood-fill
          data[i * 4] = 30;
          data[i * 4 + 1] = 41;
          data[i * 4 + 2] = 59;
          data[i * 4 + 3] = 120; // dark dim background placeholder
        }
      }
    }

    ctx.putImageData(imgData, 0, 0);

    // Draw keyring overlays on top of the pixels
    if (settings.keyringEnabled) {
      // Find the pixel positions for the keyring hole center
      const centerX = ((settings.keyringX / settings.widthMM) + 0.5) * imageWidth;
      const centerY = (0.5 - (settings.keyringY / settings.heightMM)) * imageHeight;

      const scale = Math.min(imageWidth / settings.widthMM, imageHeight / settings.heightMM);
      const rPixel = (settings.keyringDiameter / 2) * scale;
      const RPixel = rPixel + 0.8 * scale;

      // 1. Draw Outer Reinforcing Ring (Green)
      ctx.beginPath();
      ctx.arc(centerX, centerY, RPixel, 0, Math.PI * 2);
      ctx.strokeStyle = '#10b981'; // Emerald
      ctx.lineWidth = Math.max(1.5, 0.8 * scale);
      ctx.stroke();

      // 2. Draw Inner Hole (Red/Crimson)
      ctx.beginPath();
      ctx.arc(centerX, centerY, rPixel, 0, Math.PI * 2);
      ctx.strokeStyle = '#ef4444'; // Red
      ctx.lineWidth = Math.max(1.5, 0.4 * scale);
      ctx.stroke();

      // 3. Draw Center Marker
      ctx.beginPath();
      ctx.arc(centerX, centerY, 3, 0, Math.PI * 2);
      ctx.fillStyle = '#f59e0b'; // Amber center dot
      ctx.fill();
    }
  }, [assignments, colors, imageWidth, imageHeight, settings]);

  // 4. Re-calculate the 3D Model Group whenever colors, settings, or assignments change
  useEffect(() => {
    if (assignments.length === 0 || colors.length === 0 || imageWidth === 0 || imageHeight === 0) {
      setModelGroup(null);
      setModelMeshes([]);
      return;
    }

    // Build model meshes asynchronously to prevent UI freeze
    const buildModel = () => {
      const { group, meshes } = generate3DModelGroup(
        assignments,
        colors,
        imageWidth,
        imageHeight,
        settings
      );
      setModelGroup(group);
      setModelMeshes(meshes);
    };

    buildModel();
  }, [assignments, colors, imageWidth, imageHeight, settings]);

  // 5. Handling Image Uploads & Drag-and-Drop
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      loadAndSetImage(e.target.files[0]);
    }
  };

  const loadAndSetImage = (file: File) => {
    const reader = new FileReader();
    reader.onload = (event) => {
      if (event.target?.result) {
        const img = new Image();
        img.onload = () => {
          setOriginalImage(img);
          setFileName(sanitizeFilename(file.name));
          processImage(img, settings, true);
        };
        img.src = event.target.result as string;
      }
    };
    reader.readAsDataURL(file);
  };

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === "dragenter" || e.type === "dragover") {
      setDragActive(true);
    } else if (e.type === "dragleave") {
      setDragActive(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);

    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      loadAndSetImage(e.dataTransfer.files[0]);
    }
  };

  // 6. Action Functions (Download, Custom Palettes, Presets)
  const downloadSTL = () => {
    if (modelMeshes.length === 0) return;

    setLoading(true);
    setLoadingMessage('Compiling high-efficiency Binary STL...');

    setTimeout(() => {
      try {
        const blob = exportToBinarySTL(modelMeshes);
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        const nameToUse = fileName.trim() || 'my_3d_model';
        link.download = `${nameToUse}.stl`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
      } catch (err) {
        console.error(err);
        alert('Failed to export STL');
      } finally {
        setLoading(false);
      }
    }, 50);
  };

  const download3MF = async () => {
    if (modelMeshes.length === 0) return;

    setLoading(true);
    setLoadingMessage('Generating multi-material 3MF package...');

    try {
      const blob = await exportToMultiPart3MF(modelMeshes);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      const nameToUse = fileName.trim() || 'my_3d_model';
      link.download = `${nameToUse}.3mf`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error(err);
      alert('Failed to export 3MF package');
    } finally {
      setLoading(false);
    }
  };

  // Color modification
  const toggleColorActive = (idx: number) => {
    const updated = [...colors];
    updated[idx].active = !updated[idx].active;
    setColors(updated);
  };

  const updateColorHex = (idx: number, hex: string) => {
    const updated = [...colors];
    updated[idx].hex = hex;
    setColors(updated);
  };

  // Printing Filament estimate computation
  const computePrintingEstimates = () => {
    const activeMeshes = modelMeshes;
    const totalMeshesCount = modelMeshes.length;

    // Estimate total layers
    const totalLayers = Math.round(settings.thickness / settings.layerHeight);

    // In stacked mode, the number of filament change events (filament swaps) is typically: active color count - 1
    // In puzzle mode, unless printed as single parts and assembled, filament is swapped at each layer height boundary if printed on the same bed,
    // which multi-material units do automatically!
    const activeSwaps = settings.puzzleMode
      ? activeMeshes.length > 1 ? (totalLayers * (activeMeshes.length - 1)) : 0
      : activeMeshes.length - 1;

    return {
      layers: totalLayers,
      swaps: activeSwaps > 0 ? activeSwaps : 0,
      totalParts: totalMeshesCount,
    };
  };

  const printingStats = computePrintingEstimates();

  return (
    <div className="flex flex-col min-h-screen bg-slate-950 text-slate-100">

      {/* 1. Header Bar */}
      <header className="flex items-center justify-between px-6 py-4 border-b border-slate-800 bg-slate-900/50 backdrop-blur-md sticky top-0 z-40">
        <div className="flex items-center gap-3">
          <div className="bg-indigo-600 p-2 rounded-lg text-white shadow-lg shadow-indigo-500/20">
            <Sparkles className="w-6 h-6 animate-pulse" />
          </div>
          <div>
            <h1 className="text-lg font-bold tracking-tight bg-gradient-to-r from-indigo-400 via-cyan-400 to-emerald-400 bg-clip-text text-transparent">
              Multi-Color 2D-to-3D Generator
            </h1>
            <p className="text-xs text-slate-400">Production-Ready Multi-Material STL &amp; Multi-Part 3MF Exporter</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-2 px-4 py-2 bg-slate-800 hover:bg-slate-700 active:bg-slate-750 transition text-sm font-semibold rounded-lg border border-slate-700"
          >
            <Upload className="w-4 h-4" />
            Upload Image
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".png,.jpg,.jpeg,.svg"
            onChange={handleFileChange}
            className="hidden"
          />
          <button
            onClick={generateDefaultSample}
            title="Reset to rainbow sample image"
            className="p-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg border border-slate-700 transition"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* 2. Main Dashboard Layout */}
      <main className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-6 p-6 overflow-hidden">

        {/* Left Sidebar Pane - Controls (5 Cols) */}
        <div className="lg:col-span-5 flex flex-col gap-6 overflow-y-auto max-h-[calc(100vh-130px)] pr-1">

          {/* Drag & Drop Upload Zone */}
          {(!originalImage) && (
            <div
              onDragEnter={handleDrag}
              onDragOver={handleDrag}
              onDragLeave={handleDrag}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              className={`flex flex-col items-center justify-center p-8 border-2 border-dashed rounded-xl cursor-pointer transition text-center min-h-[160px] ${
                dragActive
                  ? 'border-indigo-500 bg-indigo-500/10 text-indigo-200'
                  : 'border-slate-700 hover:border-slate-600 bg-slate-900/30'
              }`}
            >
              <Upload className="w-10 h-10 text-indigo-400 mb-3" />
              <p className="text-sm font-semibold text-slate-200">Drag &amp; drop your image here, or browse</p>
              <p className="text-xs text-slate-500 mt-1">PNG, JPG, SVG up to 10MB (automatically downscaled for speed)</p>
            </div>
          )}

          {/* Post-Processing & Smoothing Sidebar Section */}
          {colors.length > 0 && (
            <section className="bg-slate-900/50 border border-slate-800 rounded-xl p-5 shadow-sm flex flex-col gap-4">
              <button
                onClick={() => setIsPostProcessingOpen(!isPostProcessingOpen)}
                className="flex items-center justify-between w-full text-left"
              >
                <h2 className="text-sm font-semibold text-slate-200 flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-indigo-400" />
                  Post-Processing &amp; Smoothing
                </h2>
                <span className="text-xs text-slate-400 font-mono">
                  {isPostProcessingOpen ? '▼' : '▶'}
                </span>
              </button>

              {isPostProcessingOpen && (
                <div className="flex flex-col gap-4 pt-3 border-t border-slate-800/80">
                  {/* Connected Component / Island Removal Threshold */}
                  <div>
                    <div className="flex items-center justify-between text-xs font-medium mb-1.5">
                      <span className="text-slate-300 flex items-center gap-1">
                        Noise Removal Threshold
                        <span title="Filters out isolated color islands below this pixel count and assigns them to the dominant boundary color." className="cursor-help">
                          <HelpCircle className="w-3.5 h-3.5 text-slate-500" />
                        </span>
                      </span>
                      <span className="text-indigo-400 font-mono font-bold">{settings.noiseThreshold} px</span>
                    </div>
                    <input
                      type="range"
                      min="0"
                      max="20"
                      step="1"
                      value={settings.noiseThreshold}
                      onChange={(e) => setSettings({ ...settings, noiseThreshold: parseInt(e.target.value) })}
                      className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-indigo-500"
                    />
                    <span className="text-[10px] text-slate-500">
                      0 = Disable filtering. Higher values remove more stray pixels.
                    </span>
                  </div>

                  {/* Douglas-Peucker Contour Simplification Tolerance */}
                  <div>
                    <div className="flex items-center justify-between text-xs font-medium mb-1.5">
                      <span className="text-slate-300 flex items-center gap-1">
                        Edge Smoothing
                        <span title="Controls Douglas-Peucker curve simplification tolerance. Higher values make paths smoother with fewer vertices." className="cursor-help">
                          <HelpCircle className="w-3.5 h-3.5 text-slate-500" />
                        </span>
                      </span>
                      <span className="text-emerald-400 font-mono font-bold">{settings.edgeSmoothing.toFixed(1)} px</span>
                    </div>
                    <input
                      type="range"
                      min="0.0"
                      max="5.0"
                      step="0.1"
                      value={settings.edgeSmoothing}
                      onChange={(e) => setSettings({ ...settings, edgeSmoothing: parseFloat(e.target.value) })}
                      className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-emerald-500"
                    />
                    <span className="text-[10px] text-slate-500">
                      0.0 = Pixel-perfect tracing. Higher values produce smoother paths.
                    </span>
                  </div>
                </div>
              )}
            </section>
          )}

          {/* Color Palette Panel */}
          {colors.length > 0 && (
            <section className="bg-slate-900/50 border border-slate-800 rounded-xl p-5 shadow-sm">
              <div className="flex items-center justify-between mb-4 pb-2 border-b border-slate-800/80">
                <h2 className="text-sm font-semibold text-slate-200 flex items-center gap-2">
                  <Palette className="w-4 h-4 text-cyan-400" />
                  Color Palette Customization
                </h2>
                <span className="text-xs text-slate-500">Click swatch to override color</span>
              </div>

              {/* Smart Background Removal Toggle */}
              <div className="mb-4 p-3 bg-slate-950/60 rounded-xl border border-slate-800 flex items-center justify-between">
                <div className="flex flex-col">
                  <span className="text-xs font-semibold text-slate-200">Smart Background Removal</span>
                  <span className="text-[10px] text-slate-400">Flood-fill background from edges to keep inner details of same color</span>
                </div>
                <button
                  onClick={() => setSettings({ ...settings, smartBackgroundRemoval: !settings.smartBackgroundRemoval })}
                  className={`w-9 h-5 rounded-full transition relative flex items-center ${
                    settings.smartBackgroundRemoval ? 'bg-indigo-600' : 'bg-slate-800'
                  }`}
                >
                  <span
                    className={`w-3.5 h-3.5 bg-white rounded-full transition absolute ${
                      settings.smartBackgroundRemoval ? 'left-4.5' : 'left-1'
                    }`}
                  />
                </button>
              </div>

              {/* Color Sensitivity / Merge Threshold Slider */}
              <div className="mb-6 p-4.5 bg-slate-950/60 rounded-xl border border-slate-800 flex flex-col gap-2">
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span className="text-slate-200 flex items-center gap-1.5">
                    Color Sensitivity / Merge Threshold
                    <span title="Deduplicates visually similar colors based on LAB space perceptual difference (Delta E). Higher values merge more colors." className="cursor-help">
                      <HelpCircle className="w-3.5 h-3.5 text-slate-500" />
                    </span>
                  </span>
                  <span className="text-cyan-400 font-mono font-bold">{settings.colorMergeThreshold} ΔE</span>
                </div>
                <input
                  type="range"
                  min="5"
                  max="30"
                  step="1"
                  value={settings.colorMergeThreshold}
                  onChange={(e) => {
                    const val = parseInt(e.target.value);
                    setSettings({ ...settings, colorMergeThreshold: val });
                    if (originalImage) {
                      processImage(originalImage, { ...settings, colorMergeThreshold: val });
                    }
                  }}
                  className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-cyan-500"
                />
                <div className="flex justify-between text-[10px] text-slate-500 font-mono mt-1">
                  <span>5 (More Colors)</span>
                  <span>12 (Default)</span>
                  <span>30 (Fewer Colors)</span>
                </div>
              </div>

              {/* Color Swatches Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {colors.map((colorSpec, idx) => (
                  <div
                    key={idx}
                    className={`relative p-2.5 rounded-lg border transition-all ${
                      colorSpec.active
                        ? 'bg-slate-850 border-slate-700/80 hover:border-slate-600'
                        : 'bg-slate-900/20 border-slate-800/50 opacity-50'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => toggleColorActive(idx)}
                        className={`w-5 h-5 rounded flex items-center justify-center border text-xs transition ${
                          colorSpec.active
                            ? 'bg-emerald-500/20 border-emerald-500/60 text-emerald-300'
                            : 'bg-slate-800 border-slate-700 text-slate-500'
                        }`}
                        title={colorSpec.active ? "Exclude this color from print" : "Include this color in print"}
                      >
                        {colorSpec.active ? <Check className="w-3.5 h-3.5" /> : <X className="w-3 h-3" />}
                      </button>

                      <div
                        onClick={() => setEditingSwatchIndex(editingSwatchIndex === idx ? null : idx)}
                        className="w-8 h-6 rounded-md cursor-pointer border border-black/40 shadow-sm flex-1 relative group"
                        style={{ backgroundColor: colorSpec.hex }}
                        title="Click to recolor"
                      >
                        <div className="absolute inset-0 bg-black/20 opacity-0 group-hover:opacity-100 transition rounded-md flex items-center justify-center">
                          <span className="text-[9px] text-white font-semibold">EDIT</span>
                        </div>
                      </div>
                    </div>
                    <div className="text-[10px] text-slate-400 mt-2 font-mono text-center flex items-center justify-center gap-1">
                      <span>Color Slot {idx + 1}:</span>
                      <span className="font-semibold uppercase text-slate-300">{colorSpec.hex}</span>
                    </div>

                    {/* Inline Swatch override popover */}
                    {editingSwatchIndex === idx && (
                      <div className="absolute top-full left-0 right-0 mt-2 p-3 bg-slate-800 border border-slate-700 rounded-lg shadow-xl z-50 flex flex-col gap-2.5">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-slate-200">Select Color</span>
                          <button
                            onClick={() => setEditingSwatchIndex(null)}
                            className="p-1 hover:bg-slate-700 rounded text-slate-400"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <div className="grid grid-cols-4 gap-1.5">
                          {PRESET_OVERRIDE_COLORS.map((preset) => (
                            <button
                              key={preset}
                              onClick={() => updateColorHex(idx, preset)}
                              className="w-full h-5 rounded border border-black/20"
                              style={{ backgroundColor: preset }}
                              title={preset}
                            />
                          ))}
                        </div>
                        <div className="flex items-center gap-2 pt-1 border-t border-slate-700/80">
                          <span className="text-[10px] text-slate-400">Custom:</span>
                          <input
                            type="color"
                            value={colorSpec.hex}
                            onChange={(e) => updateColorHex(idx, e.target.value)}
                            className="w-full h-6 p-0 border-0 bg-transparent cursor-pointer"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Color Boundary Outline Settings Panel */}
          {colors.length > 0 && (
            <section className="bg-slate-900/50 border border-slate-800 rounded-xl p-5 shadow-sm flex flex-col gap-4">
              <div className="flex items-center justify-between pb-2 border-b border-slate-800/80">
                <h2 className="text-sm font-semibold text-slate-200 flex items-center gap-2">
                  <Palette className="w-4 h-4 text-indigo-400" />
                  Color Boundary Outline
                </h2>
                <button
                  onClick={() => setSettings({ ...settings, outlineEnabled: !settings.outlineEnabled })}
                  className={`w-9 h-5 rounded-full transition relative flex items-center ${
                    settings.outlineEnabled ? 'bg-indigo-600' : 'bg-slate-800'
                  }`}
                >
                  <span
                    className={`w-3.5 h-3.5 bg-white rounded-full transition absolute ${
                      settings.outlineEnabled ? 'left-4.5' : 'left-1'
                    }`}
                  />
                </button>
              </div>

              {settings.outlineEnabled && (
                <div className="flex flex-col gap-4 pt-1">
                  {/* Outline Width Slider */}
                  <div>
                    <div className="flex items-center justify-between text-xs font-medium mb-1.5">
                      <span className="text-slate-300">Outline Width (0.4 - 3.0 mm)</span>
                      <span className="text-indigo-400 font-mono font-bold">{settings.outlineWidthMM.toFixed(1)} mm</span>
                    </div>
                    <input
                      type="range"
                      min="0.4"
                      max="3.0"
                      step="0.1"
                      value={settings.outlineWidthMM}
                      onChange={(e) => setSettings({ ...settings, outlineWidthMM: parseFloat(e.target.value) })}
                      className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-indigo-500"
                    />
                    <div className="flex justify-between text-[10px] text-slate-500 mt-1">
                      <span>0.8mm (Recommended)</span>
                      <span>3.0mm max</span>
                    </div>
                  </div>

                  {/* Outline Color Selector */}
                  <div className="flex items-center justify-between pt-1 border-t border-slate-800/50">
                    <span className="text-xs text-slate-300">Outline Color</span>
                    <div className="flex items-center gap-2">
                      {/* Preset Swatches: Black, White, Dark Grey */}
                      <div className="flex gap-1.5">
                        {[
                          { hex: '#000000', label: 'Black' },
                          { hex: '#ffffff', label: 'White' },
                          { hex: '#374151', label: 'Dark Grey' }
                        ].map((preset) => (
                          <button
                            key={preset.hex}
                            onClick={() => setSettings({ ...settings, outlineColor: preset.hex })}
                            className={`w-5 h-5 rounded-md border transition-transform ${
                              settings.outlineColor.toLowerCase() === preset.hex.toLowerCase()
                                ? 'border-indigo-400 ring-2 ring-indigo-500/20 scale-110'
                                : 'border-slate-700 hover:scale-105'
                            }`}
                            style={{ backgroundColor: preset.hex }}
                            title={preset.label}
                          />
                        ))}
                      </div>

                      {/* Custom Color Picker */}
                      <input
                        type="color"
                        value={settings.outlineColor}
                        onChange={(e) => setSettings({ ...settings, outlineColor: e.target.value })}
                        className="w-6 h-6 p-0 border-0 bg-transparent cursor-pointer rounded"
                        title="Custom Color"
                      />
                    </div>
                  </div>
                </div>
              )}
            </section>
          )}

          {/* Extrusion & Printing Parameters Slider Panel */}
          <section className="bg-slate-900/50 border border-slate-800 rounded-xl p-5 shadow-sm flex flex-col gap-5">
            <div className="flex items-center justify-between pb-2 border-b border-slate-800/80">
              <h2 className="text-sm font-semibold text-slate-200 flex items-center gap-2">
                <Sliders className="w-4 h-4 text-indigo-400" />
                3D Model Settings
              </h2>
            </div>

            {/* Print Mode Segment */}
            <div className="grid grid-cols-2 gap-2 p-1 bg-slate-950/80 rounded-lg border border-slate-800/60">
              <button
                onClick={() => setSettings({ ...settings, puzzleMode: true })}
                className={`py-1.5 text-xs font-semibold rounded-md transition ${
                  settings.puzzleMode
                    ? 'bg-indigo-600 text-white shadow-md shadow-indigo-500/10'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Puzzle (Flush Multi-Color)
              </button>
              <button
                onClick={() => setSettings({ ...settings, puzzleMode: false })}
                className={`py-1.5 text-xs font-semibold rounded-md transition ${
                  !settings.puzzleMode
                    ? 'bg-indigo-600 text-white shadow-md shadow-indigo-500/10'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Stacked Layers
              </button>
            </div>

            {/* X & Y Dimensions with Aspect Ratio Lock */}
            <div className="p-3.5 bg-slate-950/60 rounded-xl border border-slate-800 flex flex-col gap-4">
              <div className="flex items-center justify-between pb-1.5 border-b border-slate-800/50">
                <span className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                  <Box className="w-4 h-4 text-indigo-400" />
                  Dimensions (Millimeters)
                </span>

                {/* Aspect Ratio Lock Toggle */}
                <button
                  onClick={() => setSettings({ ...settings, aspectRatioLock: !settings.aspectRatioLock })}
                  className={`flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-semibold transition border ${
                    settings.aspectRatioLock
                      ? 'bg-indigo-600/15 border-indigo-500/30 text-indigo-300'
                      : 'bg-slate-900 border-slate-800 text-slate-400'
                  }`}
                  title="Lock Aspect Ratio"
                >
                  {settings.aspectRatioLock ? (
                    <>
                      <Check className="w-3 h-3" /> Lock Aspect Ratio (ON)
                    </>
                  ) : (
                    <>
                      <X className="w-3 h-3" /> Lock Aspect Ratio (OFF)
                    </>
                  )}
                </button>
              </div>

              {/* X Dimension Control */}
              <div>
                <div className="flex items-center justify-between text-xs font-medium mb-1.5">
                  <span className="text-slate-300">Width (X-Axis)</span>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min="10"
                      max="300"
                      step="0.1"
                      value={settings.widthMM}
                      onChange={(e) => handleWidthChange(parseFloat(e.target.value) || 10)}
                      className="w-16 bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-right font-mono text-xs text-indigo-400 font-bold focus:outline-none focus:border-indigo-500"
                    />
                    <span className="text-slate-400 text-[10px] font-mono">mm</span>
                  </div>
                </div>
                <input
                  type="range"
                  min="10"
                  max="300"
                  step="1"
                  value={settings.widthMM}
                  onChange={(e) => handleWidthChange(parseFloat(e.target.value))}
                  className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-indigo-500"
                />
              </div>

              {/* Y Dimension Control */}
              <div>
                <div className="flex items-center justify-between text-xs font-medium mb-1.5">
                  <span className="text-slate-300">Height (Y-Axis)</span>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min="10"
                      max="300"
                      step="0.1"
                      value={settings.heightMM}
                      onChange={(e) => handleHeightChange(parseFloat(e.target.value) || 10)}
                      className="w-16 bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-right font-mono text-xs text-indigo-400 font-bold focus:outline-none focus:border-indigo-500"
                    />
                    <span className="text-slate-400 text-[10px] font-mono">mm</span>
                  </div>
                </div>
                <input
                  type="range"
                  min="10"
                  max="300"
                  step="1"
                  value={settings.heightMM}
                  onChange={(e) => handleHeightChange(parseFloat(e.target.value))}
                  className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-indigo-500"
                />
              </div>
            </div>

            {/* Thickness Slider */}
            <div>
              <div className="flex items-center justify-between text-xs font-medium mb-1.5">
                <span className="text-slate-300 flex items-center gap-1">
                  Model Thickness
                  <span title="Full thickness height of all color parts combined" className="cursor-help">
                    <HelpCircle className="w-3.5 h-3.5 text-slate-500" />
                  </span>
                </span>
                <span className="text-indigo-400 font-mono font-bold">{settings.thickness.toFixed(1)} mm</span>
              </div>
              <input
                type="range"
                min="0.5"
                max="10.0"
                step="0.1"
                value={settings.thickness}
                onChange={(e) => setSettings({ ...settings, thickness: parseFloat(e.target.value) })}
                className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-indigo-500"
              />
            </div>

            {/* Color Count Slider */}
            <div>
              <div className="flex items-center justify-between text-xs font-medium mb-1.5">
                <span className="text-slate-300">Detected Dominant Colors (2 - 8)</span>
                <span className="text-cyan-400 font-mono font-bold">{settings.numColors} colors</span>
              </div>
              <input
                type="range"
                min="2"
                max="8"
                step="1"
                value={settings.numColors}
                onChange={(e) => {
                  const val = parseInt(e.target.value);
                  setSettings({ ...settings, numColors: val });
                  if (originalImage) {
                    processImage(originalImage, { ...settings, numColors: val });
                  }
                }}
                className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-cyan-500"
              />
            </div>

            {/* Processing Resolution Dropdown */}
            <div>
              <div className="flex items-center justify-between text-xs font-medium mb-1.5">
                <span className="text-slate-300 flex items-center gap-1">
                  Processing Resolution
                  <span title="Controls the grid size used to trace the model. Higher resolution means crisper details but longer processing times." className="cursor-help">
                    <HelpCircle className="w-3.5 h-3.5 text-slate-500" />
                  </span>
                </span>
                <span className="text-emerald-400 font-semibold font-mono">
                  {settings.resolution}px
                </span>
              </div>
              <select
                value={settings.resolution}
                onChange={(e) => {
                  const res = parseInt(e.target.value);
                  setSettings({ ...settings, resolution: res });
                  if (originalImage) {
                    processImage(originalImage, { ...settings, resolution: res });
                  }
                }}
                className="w-full bg-slate-900 border border-slate-700 hover:border-slate-600 rounded-lg px-3 py-2 text-xs font-semibold text-slate-200 focus:outline-none focus:border-indigo-500 transition cursor-pointer"
              >
                <option value={256}>Draft (256px) - Fast preview</option>
                <option value={512}>Standard (512px)</option>
                <option value={1024}>High (1024px) - Default (Recommended)</option>
                <option value={2048}>Ultra / Native (2048px) - Max crispness</option>
              </select>
            </div>

            {/* Keyring Hole Generator Section */}
            <div className="p-3.5 bg-slate-950/60 rounded-xl border border-slate-800 flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                  <HelpCircle className="w-4 h-4 text-emerald-400" />
                  Keyring Hole Generator
                </span>
                <button
                  onClick={() => setSettings({ ...settings, keyringEnabled: !settings.keyringEnabled })}
                  className={`w-9 h-5 rounded-full transition relative flex items-center ${
                    settings.keyringEnabled ? 'bg-indigo-600' : 'bg-slate-800'
                  }`}
                >
                  <span
                    className={`w-3.5 h-3.5 bg-white rounded-full transition absolute ${
                      settings.keyringEnabled ? 'left-4.5' : 'left-1'
                    }`}
                  />
                </button>
              </div>

              {settings.keyringEnabled && (
                <div className="flex flex-col gap-4 pt-2.5 border-t border-slate-800/80">
                  {/* Tip banner */}
                  <div className="p-2.5 bg-indigo-950/40 border border-indigo-900/40 rounded-lg text-[10px] text-indigo-300 leading-relaxed">
                    💡 <strong>Tip:</strong> Toggle the <strong>"2D Segmented Canvas"</strong> tab above to easily drag and drop the keyring hole position directly on the image with your mouse or touch!
                  </div>

                  {/* Hole Diameter */}
                  <div>
                    <div className="flex items-center justify-between text-[11px] mb-1">
                      <span className="text-slate-400">Hole Diameter (2.0 - 8.0 mm)</span>
                      <span className="text-indigo-400 font-mono font-semibold">{settings.keyringDiameter.toFixed(1)} mm</span>
                    </div>
                    <input
                      type="range"
                      min="2.0"
                      max="8.0"
                      step="0.1"
                      value={settings.keyringDiameter}
                      onChange={(e) => setSettings({ ...settings, keyringDiameter: parseFloat(e.target.value) })}
                      className="w-full h-1 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-indigo-500"
                    />
                    <div className="text-[9px] text-slate-500 mt-0.5">
                      Includes auto-reinforcing 0.8mm solid ring surrounding the hole.
                    </div>
                  </div>

                  {/* Position X */}
                  <div>
                    <div className="flex items-center justify-between text-[11px] mb-1">
                      <span className="text-slate-400">Hole Position X (Offset)</span>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          step="0.1"
                          value={settings.keyringX}
                          onChange={(e) => setSettings({ ...settings, keyringX: parseFloat(e.target.value) || 0 })}
                          className="w-14 bg-slate-900 border border-slate-700 rounded px-1 py-0.5 text-right font-mono text-xs text-indigo-400"
                        />
                        <span className="text-slate-500 text-[10px]">mm</span>
                      </div>
                    </div>
                    <input
                      type="range"
                      min={-(settings.widthMM / 2 + 15)}
                      max={settings.widthMM / 2 + 15}
                      step="0.1"
                      value={settings.keyringX}
                      onChange={(e) => setSettings({ ...settings, keyringX: parseFloat(e.target.value) })}
                      className="w-full h-1 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-indigo-500"
                    />
                  </div>

                  {/* Position Y */}
                  <div>
                    <div className="flex items-center justify-between text-[11px] mb-1">
                      <span className="text-slate-400">Hole Position Y (Offset)</span>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          step="0.1"
                          value={settings.keyringY}
                          onChange={(e) => setSettings({ ...settings, keyringY: parseFloat(e.target.value) || 0 })}
                          className="w-14 bg-slate-900 border border-slate-700 rounded px-1 py-0.5 text-right font-mono text-xs text-indigo-400"
                        />
                        <span className="text-slate-500 text-[10px]">mm</span>
                      </div>
                    </div>
                    <input
                      type="range"
                      min={-(settings.heightMM / 2 + 15)}
                      max={settings.heightMM / 2 + 15}
                      step="0.1"
                      value={settings.keyringY}
                      onChange={(e) => setSettings({ ...settings, keyringY: parseFloat(e.target.value) })}
                      className="w-full h-1 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-indigo-500"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Extra Layer Height Setting */}
            <div>
              <div className="flex items-center justify-between text-xs font-medium mb-1.5">
                <span className="text-slate-300">Layer Height Settings</span>
                <span className="text-indigo-400 font-mono font-bold">{settings.layerHeight} mm</span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {[0.08, 0.12, 0.20].map((lh) => (
                  <button
                    key={lh}
                    onClick={() => setSettings({ ...settings, layerHeight: lh })}
                    className={`py-1 text-xs font-mono border rounded-md transition ${
                      settings.layerHeight === lh
                        ? 'bg-indigo-600/20 border-indigo-500 text-indigo-200 font-bold'
                        : 'bg-slate-950/40 border-slate-850 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {lh === 0.08 ? '0.08 ExtraFine' : lh === 0.12 ? '0.12 Fine' : '0.20 Standard'}
                  </button>
                ))}
              </div>
            </div>
          </section>

          {/* Export Settings Panel */}
          {colors.length > 0 && (
            <section className="bg-slate-900/50 border border-slate-800 rounded-xl p-5 shadow-sm flex flex-col gap-4">
              <div className="flex items-center justify-between pb-2 border-b border-slate-800/80">
                <h2 className="text-sm font-semibold text-slate-200 flex items-center gap-2">
                  <Download className="w-4 h-4 text-indigo-400" />
                  Export Settings
                </h2>
              </div>

              {/* File Name Text Input */}
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  File Name
                </label>
                <input
                  type="text"
                  value={fileName}
                  onChange={(e) => setFileName(e.target.value)}
                  placeholder="my_3d_model"
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs font-semibold text-slate-200 focus:outline-none focus:border-indigo-500 transition"
                />
                <span className="text-[10px] text-slate-500 mt-1 block">
                  Saves as {fileName ? `${fileName}.stl` : 'my_3d_model.stl'} or {fileName ? `${fileName}.3mf` : 'my_3d_model.3mf'}
                </span>
              </div>

              {/* Action Buttons */}
              <div className="flex flex-col gap-2.5 pt-2">
                <button
                  onClick={downloadSTL}
                  disabled={modelMeshes.length === 0}
                  className="flex items-center justify-center gap-2 px-4 py-2.5 bg-slate-800 hover:bg-slate-700 active:bg-slate-750 disabled:opacity-50 text-slate-200 hover:text-white rounded-lg text-xs font-semibold border border-slate-700 transition w-full"
                >
                  <Download className="w-4 h-4" />
                  Export Single STL
                </button>
                <button
                  onClick={download3MF}
                  disabled={modelMeshes.length === 0}
                  className="flex items-center justify-center gap-2 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-500 active:bg-indigo-650 disabled:opacity-50 text-white rounded-lg text-xs font-bold transition shadow-md shadow-indigo-600/10 w-full"
                >
                  <Download className="w-4 h-4" />
                  Export Multi-Material 3MF
                </button>
              </div>
            </section>
          )}

          {/* Model Statistics Panel */}
          <section className="bg-slate-900/50 border border-slate-800 rounded-xl p-5 shadow-sm">
            <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-3">
              Print Preparation &amp; Estimates
            </h3>
            <div className="grid grid-cols-3 gap-4 text-center">
              <div className="p-2.5 bg-slate-950/40 rounded-lg border border-slate-850">
                <div className="text-sm font-bold text-slate-100">{printingStats.layers}</div>
                <div className="text-[10px] text-slate-500 uppercase mt-0.5">Total Layers</div>
              </div>
              <div className="p-2.5 bg-slate-950/40 rounded-lg border border-slate-850">
                <div className="text-sm font-bold text-slate-100">{printingStats.swaps}</div>
                <div className="text-[10px] text-slate-500 uppercase mt-0.5">Material Swaps</div>
              </div>
              <div className="p-2.5 bg-slate-950/40 rounded-lg border border-slate-850">
                <div className="text-sm font-bold text-slate-100">{printingStats.totalParts}</div>
                <div className="text-[10px] text-slate-500 uppercase mt-0.5">Separate Parts</div>
              </div>
            </div>
            <p className="text-[10px] text-slate-500 mt-3.5 leading-relaxed text-center">
              * Material swaps count assumes a single bed model print. Always review actual multi-part coordinates in compatible 3D slicers (e.g. OrcaSlicer, PrusaSlicer, etc.) before slicing.
            </p>
          </section>
        </div>

        {/* Right Area - Canvas Preview (7 Cols) */}
        <div className="lg:col-span-7 flex flex-col gap-4">

          {/* Preview Tab Control Header */}
          <div className="flex items-center justify-between bg-slate-900/50 p-1.5 rounded-xl border border-slate-850">
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => setActiveTab('3d')}
                className={`flex items-center gap-2 px-4 py-1.5 text-xs font-semibold rounded-lg transition ${
                  activeTab === '3d'
                    ? 'bg-slate-800 text-white border border-slate-700'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Box className="w-3.5 h-3.5" />
                3D Interactive Preview
              </button>
              <button
                onClick={() => setActiveTab('2d')}
                className={`flex items-center gap-2 px-4 py-1.5 text-xs font-semibold rounded-lg transition ${
                  activeTab === '2d'
                    ? 'bg-slate-800 text-white border border-slate-700'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                2D Segmented Canvas
              </button>
            </div>

            <div className="flex items-center gap-2">
              {/* STL Download button */}
              <button
                onClick={downloadSTL}
                disabled={modelMeshes.length === 0}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-850 hover:bg-slate-750 disabled:opacity-50 text-slate-200 hover:text-white rounded-lg text-xs font-semibold border border-slate-700 transition"
                title="Download standard STL model format"
              >
                <Download className="w-3.5 h-3.5" />
                Single STL
              </button>

              {/* 3MF Download button */}
              <button
                onClick={download3MF}
                disabled={modelMeshes.length === 0}
                className="flex items-center gap-1.5 px-4 py-1.5 bg-indigo-600 hover:bg-indigo-500 active:bg-indigo-650 disabled:opacity-50 text-white rounded-lg text-xs font-bold transition shadow-md shadow-indigo-600/10"
                title="Download full multi-part model package directly readable by OrcaSlicer, PrusaSlicer, and other compatible 3D slicers"
              >
                <Download className="w-3.5 h-3.5" />
                Multi-Material 3MF
              </button>
            </div>
          </div>

          {/* Core Content Area */}
          <div className="flex-1 bg-slate-900/30 border border-slate-850 rounded-xl relative overflow-hidden flex items-center justify-center p-4 min-h-[450px]">
            {loading && (
              <div className="absolute inset-0 bg-slate-950/85 backdrop-blur-sm z-30 flex flex-col items-center justify-center gap-3">
                <RefreshCw className="w-8 h-8 text-indigo-400 animate-spin" />
                <span className="text-sm font-semibold text-slate-200">{loadingMessage}</span>
              </div>
            )}

            {/* TAB: 3D Preview Canvas */}
            <div className={`w-full h-full ${activeTab === '3d' ? 'block' : 'hidden'}`}>
              <ThreeCanvas modelGroup={modelGroup} />
            </div>

            {/* TAB: 2D Quantized Pixel Canvas */}
            <div className={`w-full h-full flex items-center justify-center ${activeTab === '2d' ? 'block' : 'hidden'}`}>
              <div className="max-w-full max-h-[500px] rounded-lg overflow-hidden border border-slate-800 shadow-md relative">
                <canvas
                  ref={quantizedCanvasRef}
                  className={`max-w-full h-auto block object-contain ${settings.keyringEnabled ? 'cursor-crosshair' : 'cursor-default'}`}
                  onMouseDown={(e) => {
                    setIsDraggingKeyring(true);
                    handleCanvasInteraction(e);
                  }}
                  onMouseMove={(e) => {
                    if (isDraggingKeyring) {
                      handleCanvasInteraction(e);
                    }
                  }}
                  onMouseUp={(e) => handleCanvasInteraction(e, true)}
                  onMouseLeave={() => setIsDraggingKeyring(false)}
                  onTouchStart={(e) => {
                    setIsDraggingKeyring(true);
                    handleCanvasInteraction(e);
                  }}
                  onTouchMove={(e) => {
                    if (isDraggingKeyring) {
                      handleCanvasInteraction(e);
                    }
                  }}
                  onTouchEnd={(e) => handleCanvasInteraction(e, true)}
                />
                {settings.keyringEnabled && (
                  <div className="absolute top-2 left-2 bg-slate-900/90 backdrop-blur-md px-2 py-1 rounded text-[10px] text-slate-300 pointer-events-none select-none border border-slate-800">
                    💡 Click & Drag anywhere on canvas to reposition Keyring Hole
                  </div>
                )}
              </div>
            </div>
          </div>

        </div>
      </main>

      {/* 3. Footer */}
      <footer className="py-4 border-t border-slate-800/60 bg-slate-900/10 text-center text-xs text-slate-500">
        <p>© 2025 Multi-Color 2D-to-3D Generator. Built with standalone Three.js and high-performance Web-optimized greedy grid meshing.</p>
      </footer>

    </div>
  );
}
