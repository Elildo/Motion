/**
 * Motion Vector Studio — Application Entry Point (Pure Vanilla ES Modules)
 */

import { ProjectManager } from './project-manager.js';
import { SVGRenderer } from './svg-renderer.js';
import { PreviewEngine } from './preview-engine.js';
import { TimelineManager } from './timeline-manager.js';
import { ExportEngine } from './export-engine.js';
import { BezierEditor } from './bezier-editor.js';
import { MobileInterface } from './mobile-interface.js';

async function bootstrap() {
  const projectManager = new ProjectManager();
  const svgRenderer = new SVGRenderer(projectManager);
  const exportEngine = new ExportEngine(projectManager, svgRenderer);
  const bezierEditor = new BezierEditor(projectManager.interpolationEngine);

  let ui = null;
  const previewEngine = new PreviewEngine(projectManager, svgRenderer, (info) => {
    ui?.updatePlaybackTick(info);
  });

  const timelineManager = new TimelineManager(projectManager, previewEngine, {
    onToast: (msg) => ui?.showToast(msg),
    onOpenCurveEditor: (kf) => ui?.openCurveEditorModal(kf),
  });

  ui = new MobileInterface({
    projectManager,
    svgRenderer,
    previewEngine,
    timelineManager,
    exportEngine,
    bezierEditor,
  });

  const restored = await projectManager.restoreLastSession();
  if (!restored) {
    projectManager.loadDemoProject();
  }
  ui.init();
  if (restored) {
    ui.showToast(`Sessão restaurada: ${projectManager.config.name}`);
  }

  // Persist synchronously before page unload / tab switch
  const flushSave = () => projectManager.saveSyncBackup();
  window.addEventListener('pagehide', flushSave);
  window.addEventListener('beforeunload', flushSave);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushSave();
  });

  // Keyboard shortcuts for desktop users
  window.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      projectManager.saveNow().then(() => ui?.showToast('Progresso salvo no navegador')).catch(() => {});
      return;
    }
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;

    const k = e.key.toLowerCase();
    if (e.code === 'Space') {
      e.preventDefault();
      previewEngine.togglePlay();
    } else if ((e.metaKey || e.ctrlKey) && k === 'z') {
      e.preventDefault();
      if (e.shiftKey) projectManager.redo();
      else projectManager.undo();
    } else if ((e.metaKey || e.ctrlKey) && k === '0') {
      e.preventDefault();
      ui?.viewport.fitArtboard();
    } else if ((e.metaKey || e.ctrlKey) && k === '1') {
      e.preventDefault();
      ui?.viewport.zoom100();
    } else if ((e.metaKey || e.ctrlKey) && (e.key === '+' || e.key === '=')) {
      e.preventDefault();
      ui?.viewport.zoomBy(1.25);
    } else if ((e.metaKey || e.ctrlKey) && e.key === '-') {
      e.preventDefault();
      ui?.viewport.zoomBy(0.8);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      previewEngine.stepFrame(-1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      previewEngine.stepFrame(1);
    } else if (e.key === '[') {
      e.preventDefault();
      ui?.jumpToKeyframe(-1);
    } else if (e.key === ']') {
      e.preventDefault();
      ui?.jumpToKeyframe(1);
    } else if (!e.metaKey && !e.ctrlKey && !e.altKey) {
      if (k === 'v') ui?.viewport.setTool('pointer');
      else if (k === 'h') ui?.viewport.setTool('hand');
      else if (k === 'z') ui?.viewport.setTool('zoom');
      else if (k === 'm') ui?.viewport.setTool('marquee');
      else if (k === 'l') ui?.viewport.setTool('lasso');
      else if (k === 'i') ui?.viewport.setTool('eyedropper');
    }
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrap);
} else {
  bootstrap();
}
