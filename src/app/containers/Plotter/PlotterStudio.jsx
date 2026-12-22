import React, { PureComponent } from 'react';
import controller from 'app/lib/controller';
import {
  addObject,
  alignObjects,
  createDefaultDocument,
  deleteObjects,
  duplicateObjects,
  generateObjectId,
  moveObject,
  updateObject,
} from 'app/plotter/drawing/DocumentModel';
import { CommandHistory } from 'app/plotter/drawing/CommandHistory';
import { importSvgString } from 'app/plotter/importers/SvgImporter';
import { traceRasterImageData } from 'app/plotter/importers/RasterTracer';
import { generateGCode } from 'app/plotter/gcode/GCodeGenerator';
import { buildPenUpReturnCommands, buildResumeRepositionCommands } from 'app/plotter/gcode/ReturnToOrigin';
import { parseGCodeForPreview, validateGCode } from 'app/plotter/gcode/GCodeParser';
import { getPenDownGCode, getPenUpGCode, getProfileById } from 'app/plotter/profiles/ControllerProfile';
import {
  deserializeProject,
  exportDocumentToSvg,
  exportLogsToCsv,
  getRecentProjects,
  loadAutosave,
  recordRecentProject,
  saveAutosave,
  serializeProject,
} from 'app/plotter/project/ProjectSerializer';
import DrawingCanvas from './DrawingCanvas';
import PlotPreviewCanvas from './PlotPreviewCanvas';
import InspectorPanel from './InspectorPanel';
import './plotter.css';

const downloadTextFile = (filename, content, mime = 'text/plain;charset=utf-8') => {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
};

export default class PlotterStudio extends PureComponent {
  history = new CommandHistory(loadAutosave() || createDefaultDocument());

  svgInputRef = null;

  pngInputRef = null;

  projectInputRef = null;

  state = {
    doc: this.history.present,
    mode: 'draw', // 'draw' | 'preview'
    tool: 'select', // 'select' | 'pan' | 'line' | 'polyline' | 'rect' | 'circle' | 'freehand' | 'text'
    selectedIds: [],
    cursorMm: { x: 0, y: 0 },
    gcodeResult: null,
    gcodeValidation: null,
    previewData: null,
    recentProjects: getRecentProjects(),

    // Controller / Device state
    ports: [],
    selectedPort: 'sim://grbl-pen-plotter',
    baudRate: 115200,
    isConnected: false,
    workflowState: 'idle', // 'idle' | 'running' | 'paused'
    activeState: 'Disconnected',
    machinePos: { x: 0, y: 0, z: 5 },
    workPos: { x: 0, y: 0, z: 5 },
    streamStatus: { total: 0, sent: 0, received: 0, state: 'idle' },
    serialLogs: [],
    lastError: null,
    returningToOrigin: null,
  };

  controllerEvents = {
    'connect': () => {
      controller.listPorts();
    },
    'startup': () => {
      controller.listPorts();
    },
    'workflow:state': (workflowState) => {
      const nextWorkflowState = workflowState || 'idle';
      this.setState((prev) => ({
        workflowState: nextWorkflowState,
        streamStatus: nextWorkflowState === 'idle'
          ? { ...prev.streamStatus, state: 'idle' }
          : { ...prev.streamStatus, state: nextWorkflowState === 'paused' ? 'paused' : 'running' },
      }));
    },
    'serialport:list': (ports) => {
      const list = Array.isArray(ports) ? ports : [];
      this.setState((prev) => {
        const hasSelected = list.some((p) => p.port === prev.selectedPort);
        const fallbackPort = list[0] ? list[0].port : 'sim://grbl-pen-plotter';
        return {
          ports: list,
          selectedPort: hasSelected ? prev.selectedPort : fallbackPort,
        };
      });
    },
    'serialport:open': (options) => {
      this.setState({
        isConnected: true,
        selectedPort: options.port || this.state.selectedPort,
        baudRate: options.baudrate || this.state.baudRate,
        activeState: 'Idle',
        workflowState: 'idle',
        lastError: null,
      });
      this.appendLog('INFO', `Connected to ${options.port} @ ${options.baudrate || 115200} baud`);
    },
    'serialport:close': () => {
      this.setState({
        isConnected: false,
        activeState: 'Disconnected',
        workflowState: 'idle',
        streamStatus: { total: 0, sent: 0, received: 0, state: 'idle' },
        lastError: null,
      });
      this.appendLog('INFO', 'Serial connection closed');
    },
    'serialport:error': (err) => {
      const message = (err && err.err && err.err.message) ||
        (err && err.message) ||
        (err && typeof err === 'object' ? JSON.stringify(err) : String(err));
      this.setState({ lastError: message });
      this.appendLog('ERR', message);
    },
    'serialport:read': (data) => {
      const msg = String(data || '').trim();
      if (msg && !msg.startsWith('<')) {
        this.appendLog('RX', msg);
      }
      if (/^(?:error|ALARM):\d+/i.test(msg)) {
        this.setState({ lastError: msg });
      } else if (/^\[MSG:Caution: Unlocked\]/i.test(msg)) {
        this.setState({ lastError: null });
      }
    },
    'serialport:write': (data) => {
      const msg = String(data || '').trim();
      if (msg && msg !== '?') {
        this.appendLog('TX', msg);
      }
    },
    'controller:state': (type, state) => {
      if (type !== 'Grbl' || !state) {
 return;
}
      const status = state.status || {};
      const mpos = status.mpos || {};
      const wpos = status.wpos || {};
      this.setState({
        activeState: status.activeState || 'Idle',
        machinePos: {
          x: parseFloat(mpos.x) || 0,
          y: parseFloat(mpos.y) || 0,
          z: parseFloat(mpos.z) || 0,
        },
        workPos: {
          x: parseFloat(wpos.x) || 0,
          y: parseFloat(wpos.y) || 0,
          z: parseFloat(wpos.z) || 0,
        },
      });
    },
    'sender:status': (status) => {
      if (!status) {
 return;
}
      this.setState((prev) => {
        let nextState = 'idle';
        if (prev.workflowState !== 'idle') {
          nextState = (status.hold || prev.workflowState === 'paused') ? 'paused' : 'running';
        }
        return {
          streamStatus: {
            total: status.total || 0,
            sent: status.sent || 0,
            received: status.received || 0,
            state: nextState,
          },
        };
      });
    },
  };

  componentDidMount() {
    Object.keys(this.controllerEvents).forEach((evt) => {
      controller.addListener(evt, this.controllerEvents[evt]);
    });
    controller.listPorts();
    window.addEventListener('keydown', this.handleKeyDown);
  }

  componentWillUnmount() {
    Object.keys(this.controllerEvents).forEach((evt) => {
      controller.removeListener(evt, this.controllerEvents[evt]);
    });
    window.removeEventListener('keydown', this.handleKeyDown);
  }

  appendLog(direction, message) {
    this.setState((prev) => ({
      serialLogs: [
        ...prev.serialLogs.slice(-299),
        { timestamp: new Date().toISOString(), direction, message },
      ],
    }));
  }

  commitDocument = (nextDoc) => {
    const prevDoc = this.state.doc;
    const plotChanged = !prevDoc ||
      prevDoc.objects !== nextDoc.objects ||
      prevDoc.workArea !== nextDoc.workArea ||
      prevDoc.profileId !== nextDoc.profileId ||
      prevDoc.plotConfig !== nextDoc.plotConfig;
    this.history.push(nextDoc);
    saveAutosave(nextDoc);
    if (plotChanged) {
      this.setState({
        doc: nextDoc,
        gcodeResult: null,
        gcodeValidation: null,
        previewData: null,
      });
    } else {
      this.setState({ doc: nextDoc });
    }
  };

  handleKeyDown = (e) => {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT')) {
      return;
    }
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) {
      e.preventDefault();
      this.handleUndo();
    } else if (mod && ((e.key.toLowerCase() === 'z' && e.shiftKey) || e.key.toLowerCase() === 'y')) {
      e.preventDefault();
      this.handleRedo();
    } else if (mod && e.key.toLowerCase() === 'd') {
      e.preventDefault();
      this.handleDuplicateSelected();
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && this.state.selectedIds.length > 0) {
      e.preventDefault();
      this.handleDeleteSelected();
    } else if (!mod) {
      const map = { v: 'select', h: 'pan', l: 'line', p: 'polyline', r: 'rect', c: 'circle', f: 'freehand', t: 'paragraph' };
      const nextTool = map[e.key.toLowerCase()];
      if (nextTool) {
 this.setState({ tool: nextTool });
}
    }
  };

  handleUndo = () => {
    if (!this.history.canUndo()) {
 return;
}
    const doc = this.history.undo();
    saveAutosave(doc);
    this.setState({
      doc,
      selectedIds: [],
      gcodeResult: null,
      gcodeValidation: null,
      previewData: null,
    });
  };

  handleRedo = () => {
    if (!this.history.canRedo()) {
 return;
}
    const doc = this.history.redo();
    saveAutosave(doc);
    this.setState({
      doc,
      selectedIds: [],
      gcodeResult: null,
      gcodeValidation: null,
      previewData: null,
    });
  };

  handleAddObject = (obj) => {
    const nextDoc = addObject(this.state.doc, obj);
    this.commitDocument(nextDoc);
    this.setState({ selectedIds: [obj.id], tool: 'select' });
  };

  handleMoveSelected = (dx, dy) => {
    let next = this.state.doc;
    for (const id of this.state.selectedIds) {
      next = moveObject(next, id, dx, dy);
    }
    this.setState({
      doc: next,
      gcodeResult: null,
      gcodeValidation: null,
      previewData: null,
    });
  };

  handleCommitMove = () => {
    this.commitDocument(this.state.doc);
  };

  handleUpdateObject = (id, patch) => {
    const nextDoc = updateObject(this.state.doc, id, patch);
    this.commitDocument(nextDoc);
  };

  handleAlignSelected = (alignment) => {
    const nextDoc = alignObjects(this.state.doc, this.state.selectedIds, alignment);
    this.commitDocument(nextDoc);
  };

  handleDuplicateSelected = () => {
    if (this.state.selectedIds.length === 0) {
 return;
}
    const { doc, newIds } = duplicateObjects(this.state.doc, this.state.selectedIds, 10);
    this.commitDocument(doc);
    this.setState({ selectedIds: newIds });
  };

  handleDeleteSelected = () => {
    if (this.state.selectedIds.length === 0) {
 return;
}
    const nextDoc = deleteObjects(this.state.doc, this.state.selectedIds);
    this.commitDocument(nextDoc);
    this.setState({ selectedIds: [] });
  };

  handleSvgFileChange = (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) {
 return;
}
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const imported = importSvgString(String(reader.result || ''), {
          fileName: file.name,
          targetWidthMm: Math.min(120, this.state.doc.workArea.width * 0.6),
        });
        const id = generateObjectId('svg');
        const nextDoc = addObject(this.state.doc, { id, ...imported });
        this.commitDocument(nextDoc);
        this.setState({ selectedIds: [id], mode: 'draw' });
      } catch (err) {
        const message = (err && err.message) || String(err);
        this.setState({ lastError: `SVG import failed: ${message}` });
        this.appendLog('ERR', `SVG import failed: ${message}`);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  handlePngFileChange = (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) {
 return;
}
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const img = new Image();
      img.onload = () => {
        const maxDim = 240;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        const imageData = ctx.getImageData(0, 0, w, h);
        const traced = traceRasterImageData(imageData, {
          fileName: file.name,
          sourceDataUrl: dataUrl,
          threshold: 128,
          targetWidthMm: Math.min(120, this.state.doc.workArea.width * 0.6),
        });
        const id = generateObjectId('raster');
        const nextDoc = addObject(this.state.doc, { id, ...traced });
        this.commitDocument(nextDoc);
        this.setState({ selectedIds: [id], mode: 'draw' });
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  handleProjectFileChange = (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) {
 return;
}
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const loaded = deserializeProject(String(reader.result || ''));
        this.history.reset(loaded);
        saveAutosave(loaded);
        const recent = recordRecentProject(loaded);
        this.setState({
          doc: loaded,
          selectedIds: [],
          recentProjects: recent,
          gcodeResult: null,
          gcodeValidation: null,
          previewData: null,
        });
      } catch (err) {
        this.appendLog('ERR', `Failed to open project: ${err.message}`);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  handleNewProject = () => {
    const fresh = createDefaultDocument();
    this.history.reset(fresh);
    saveAutosave(fresh);
    this.setState({
      doc: fresh,
      selectedIds: [],
      gcodeResult: null,
      gcodeValidation: null,
      previewData: null,
    });
  };

  handleSaveProject = () => {
    const json = serializeProject(this.state.doc);
    const recent = recordRecentProject(this.state.doc);
    this.setState({ recentProjects: recent });
    const slug = (this.state.doc.name || 'plot').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    downloadTextFile(`${slug}.gpp.json`, json, 'application/json');
  };

  handleGenerateGCode = () => {
    const result = generateGCode(this.state.doc);
    const preview = parseGCodeForPreview(result.gcode, this.state.doc.profileId);
    const gcodeValidation = validateGCode(result.gcode);
    this.setState({ gcodeResult: result, gcodeValidation, previewData: preview, mode: 'preview' });
    return result;
  };

  handleOpenRecent = (name) => {
    if (!name) {
 return;
}
    const entry = this.state.recentProjects.find((r) => r.name === name);
    if (!entry || !entry.snapshot) {
 return;
}
    try {
      const loaded = deserializeProject(entry.snapshot);
      this.history.reset(loaded);
      saveAutosave(loaded);
      this.setState({ doc: loaded, selectedIds: [], gcodeResult: null, gcodeValidation: null, previewData: null });
    } catch (err) {
      this.appendLog('ERR', `Failed to open recent project: ${err.message}`);
    }
  };

  handleStartPlot = () => {
    if (!this.state.isConnected) {
 return;
}
    const result = this.state.gcodeResult || this.handleGenerateGCode();
    const name = `${this.state.doc.name || 'plot'}.gcode`;
    this.setState({ lastError: null });
    controller.command('gcode:load', name, result.gcode, (err) => {
      if (err) {
        const message = (err && err.message) || String(err);
        this.setState({ lastError: message });
        this.appendLog('ERR', message);
        return;
      }
      controller.command('gcode:start');
    });
  };

  handlePausePlot = () => {
    if (!this.state.isConnected || this.state.returningToOrigin) {
      return;
    }
    const { machinePos, doc } = this.state;
    const pausedMPos = machinePos
      ? { x: Number(machinePos.x), y: Number(machinePos.y), z: Number(machinePos.z) }
      : null;
    this.setState({ pausedMPos, returningToOrigin: 'pause', lastError: null });
    controller.command('gcode:pause');
    const cmds = buildPenUpReturnCommands(doc.profileId);
    controller.command('gcode', cmds.join('\n'), (err) => {
      if (err) {
        this.setState({
          returningToOrigin: null,
          lastError: `Return to origin on pause failed: ${(err && err.message) || err}`,
        });
        return;
      }
      this.setState({ returningToOrigin: null });
    });
  };

  handleResumePlot = () => {
    if (!this.state.isConnected || this.state.returningToOrigin) {
      return;
    }
    const { pausedMPos, doc } = this.state;
    if (pausedMPos) {
      this.setState({ returningToOrigin: 'resume', lastError: null });
      const cmds = buildResumeRepositionCommands(pausedMPos, doc.profileId);
      controller.command('gcode', cmds.join('\n'), (err) => {
        if (err) {
          this.setState({
            returningToOrigin: null,
            lastError: `Repositioning on resume failed: ${(err && err.message) || err}`,
          });
          return;
        }
        this.setState({ pausedMPos: null, returningToOrigin: null });
        controller.command('gcode:resume');
      });
      return;
    }
    this.setState({ pausedMPos: null });
    controller.command('gcode:resume');
  };

  handleStopPlot = () => {
    if (!this.state.isConnected || this.state.returningToOrigin) {
      return;
    }
    const { doc } = this.state;
    this.setState({ pausedMPos: null, returningToOrigin: 'stop', lastError: null });
    controller.command('gcode:stop', { force: true });
    const cmds = buildPenUpReturnCommands(doc.profileId);
    setTimeout(() => {
      if (!this.state.isConnected) {
        this.setState({
          returningToOrigin: null,
          lastError: 'Return to origin interrupted: controller disconnected.',
        });
        return;
      }
      controller.command('gcode', cmds.join('\n'), (err) => {
        if (err) {
          this.setState({
            returningToOrigin: null,
            lastError: `Return to origin on stop failed: ${(err && err.message) || err}`,
          });
          return;
        }
        this.setState({ returningToOrigin: null });
      });
    }, 600);
  };

  handleUnlock = () => {
    if (!this.state.isConnected) {
 return;
}
    this.setState({ lastError: null });
    controller.command('unlock');
  };

  handleSoftReset = () => {
    if (!this.state.isConnected) {
 return;
}
    this.setState({ lastError: null });
    controller.command('reset');
  };

  handleSendRawCommand = (cmd) => {
    if (!this.state.isConnected) {
 return;
}
    const trimmed = String(cmd || '').trim();
    if (!trimmed) {
 return;
}
    if (trimmed.toUpperCase() === '$X') {
      this.setState({ lastError: null });
    }
    controller.writeln(trimmed);
  };

  handleDismissError = () => {
    this.setState({ lastError: null });
  };

  handleConnect = () => {
    const { selectedPort, baudRate } = this.state;
    controller.openPort(selectedPort, { controllerType: 'Grbl', baudrate: baudRate });
  };

  handleDisconnect = () => {
    controller.closePort(this.state.selectedPort);
  };

  handleJog = (dx, dy, feedRate) => {
    if (!this.state.isConnected) {
      return;
    }
    const cmd = `$J=G91 G21 X${dx} Y${dy} F${feedRate}`;
    controller.command('gcode', cmd);
  };

  handlePenUp = () => {
    if (!this.state.isConnected) {
      return;
    }
    const profile = getProfileById(this.state.doc.profileId);
    controller.command('gcode', getPenUpGCode(profile).join('\n'));
  };

  handlePenDown = () => {
    if (!this.state.isConnected) {
      return;
    }
    const profile = getProfileById(this.state.doc.profileId);
    controller.command('gcode', getPenDownGCode(profile).join('\n'));
  };

  render() {
    const {
      doc, mode, tool, selectedIds, cursorMm, gcodeResult, gcodeValidation, previewData, recentProjects,
      ports, selectedPort, baudRate, isConnected, workflowState, activeState, machinePos, streamStatus, serialLogs,
      lastError,
    } = this.state;

    const isSimulated = isConnected && String(selectedPort).startsWith('sim://');
    let dotClass = 'gpp-status-dot';
    if (isConnected) {
      if (activeState === 'Alarm') {
        dotClass = 'gpp-status-dot alarm';
      } else if (isSimulated) {
        dotClass = 'gpp-status-dot simulated';
      } else {
        dotClass = 'gpp-status-dot connected';
      }
    }
    let connPrefix = 'OFF';
    if (isSimulated) {
      connPrefix = 'SIM';
    } else if (isConnected) {
      connPrefix = 'USB';
    }

    const tools = [
      { id: 'select', label: 'V', title: 'Select / Move (V)' },
      { id: 'pan', label: 'H', title: 'Pan Workspace (H)' },
      { id: 'line', label: '╱', title: 'Line (L)' },
      { id: 'polyline', label: '⟋', title: 'Polyline (P, double-click to finish)' },
      { id: 'rect', label: '□', title: 'Rectangle (R)' },
      { id: 'circle', label: '○', title: 'Circle (C)' },
      { id: 'freehand', label: '∿', title: 'Freehand (F)' },
      { id: 'paragraph', label: '¶', title: 'Paragraph Handwriting (T)' },
    ];

    return (
      <div className="gpp-studio">
        {/* Hidden File Inputs */}
        <input
          ref={(el) => {
            this.svgInputRef = el;
          }}
          type="file"
          accept=".svg,image/svg+xml"
          style={{ display: 'none' }}
          onChange={this.handleSvgFileChange}
        />
        <input
          ref={(el) => {
            this.pngInputRef = el;
          }}
          type="file"
          accept=".png,.jpg,.jpeg,image/png,image/jpeg"
          style={{ display: 'none' }}
          onChange={this.handlePngFileChange}
        />
        <input
          ref={(el) => {
            this.projectInputRef = el;
          }}
          type="file"
          accept=".json,.gpp.json"
          style={{ display: 'none' }}
          onChange={this.handleProjectFileChange}
        />

        {/* Top Application Toolbar */}
        <header className="gpp-topbar">
          <div className="gpp-topbar-group">
            <div className="gpp-brand">
              <span className="gpp-brand-dot" />
              <span>GRBL Pen Plotter</span>
            </div>
            <input
              className="gpp-doc-name"
              value={doc.name}
              onChange={(e) => this.commitDocument({ ...doc, name: e.target.value })}
              title="Project Name"
            />
            <button type="button" className="gpp-btn" onClick={this.handleNewProject}>New</button>
            <button type="button" className="gpp-btn" onClick={() => this.projectInputRef && this.projectInputRef.click()}>Open</button>
            <button type="button" className="gpp-btn" onClick={this.handleSaveProject}>Save</button>
            {recentProjects.length > 0 && (
              <select
                className="gpp-select"
                style={{ width: '110px' }}
                value=""
                onChange={(e) => this.handleOpenRecent(e.target.value)}
                title="Open Recent Project"
              >
                <option value="">Recent...</option>
                {recentProjects.map((r) => (
                  <option key={r.name} value={r.name}>{r.name}</option>
                ))}
              </select>
            )}
            <button type="button" className="gpp-btn" onClick={() => downloadTextFile(`${doc.name || 'plot'}.svg`, exportDocumentToSvg(doc), 'image/svg+xml')}>
              Export SVG
            </button>
          </div>

          <div className="gpp-segmented">
            <button type="button" className={`gpp-segmented-btn ${mode === 'draw' ? 'active' : ''}`} onClick={() => this.setState({ mode: 'draw' })}>
              Draw &amp; Layout
            </button>
            <button
              type="button"
              className={`gpp-segmented-btn ${mode === 'preview' ? 'active' : ''}`}
              onClick={() => {
                if (!gcodeResult) {
                  this.handleGenerateGCode();
                } else {
                  this.setState({ mode: 'preview' });
                }
              }}
            >
              Plot Preview
            </button>
          </div>

          <div className="gpp-topbar-group">
            <button type="button" className="gpp-btn" onClick={this.handleGenerateGCode}>Generate G-Code</button>
            <button
              type="button" className="gpp-btn gpp-btn-primary" disabled={!isConnected || doc.objects.length === 0 || workflowState !== 'idle' || activeState === 'Alarm' || Boolean(this.state.returningToOrigin)}
              onClick={this.handleStartPlot}
            >
              Plot
            </button>
            <button
              type="button" className="gpp-btn gpp-btn-warn" disabled={!isConnected || workflowState !== 'running' || Boolean(this.state.returningToOrigin)}
              onClick={this.handlePausePlot}
            >Pause
            </button>
            <button
              type="button" className="gpp-btn" disabled={!isConnected || workflowState !== 'paused' || Boolean(this.state.returningToOrigin)}
              onClick={this.handleResumePlot}
            >Resume
            </button>
            <button
              type="button" className="gpp-btn gpp-btn-danger" disabled={!isConnected || workflowState === 'idle' || Boolean(this.state.returningToOrigin)}
              onClick={this.handleStopPlot}
            >Stop
            </button>

            <div className="gpp-conn-pill" title={isConnected ? `Connected to ${selectedPort}` : 'Not connected'}>
              <span className={dotClass} />
              <span>{this.state.returningToOrigin ? 'Returning to (0,0)...' : `${connPrefix} · ${activeState}`}</span>
            </div>
          </div>
        </header>

        {lastError && (
          <div className="plotter-error-banner" data-testid="plotter-error-banner" role="alert">
            <span className="plotter-error-text">{lastError}</span>
            <button
              type="button"
              className="gpp-btn plotter-error-dismiss"
              data-testid="plotter-error-dismiss"
              aria-label="Dismiss error"
              onClick={this.handleDismissError}
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Main Workspace Body */}
        <div className="gpp-body">
          {/* Left Tool Rail */}
          <nav className="gpp-toolrail">
            {tools.map((t) => (
              <button
                key={t.id}
                type="button"
                className={`gpp-tool-btn ${tool === t.id ? 'active' : ''}`}
                title={t.title}
                onClick={() => this.setState({ tool: t.id, mode: 'draw' })}
              >
                {t.label}
              </button>
            ))}
            <div className="gpp-tool-sep" />
            <button
              type="button" className="gpp-tool-btn" title="Import SVG"
              onClick={() => this.svgInputRef && this.svgInputRef.click()}
            >SVG
            </button>
            <button
              type="button" className="gpp-tool-btn" title="Import PNG (Trace)"
              onClick={() => this.pngInputRef && this.pngInputRef.click()}
            >PNG
            </button>
            <div className="gpp-tool-sep" />
            <button
              type="button" className="gpp-tool-btn" title="Undo (Cmd/Ctrl+Z)"
              disabled={!this.history.canUndo()} onClick={this.handleUndo}
            >↶
            </button>
            <button
              type="button" className="gpp-tool-btn" title="Redo (Cmd/Ctrl+Shift+Z)"
              disabled={!this.history.canRedo()} onClick={this.handleRedo}
            >↷
            </button>
          </nav>

          {/* Center Primary Canvas */}
          {mode === 'draw' ? (
            <DrawingCanvas
              doc={doc}
              tool={tool}
              selectedIds={selectedIds}
              machinePos={isConnected ? machinePos : null}
              onSelectIds={(ids) => this.setState({ selectedIds: ids })}
              onAddObject={this.handleAddObject}
              onMoveSelected={this.handleMoveSelected}
              onCommitMove={this.handleCommitMove}
              onCursorMove={(pt) => this.setState({ cursorMm: pt })}
              onTriggerSvgImport={() => this.svgInputRef && this.svgInputRef.click()}
              onTriggerPngImport={() => this.pngInputRef && this.pngInputRef.click()}
            />
          ) : (
            <PlotPreviewCanvas
              workArea={doc.workArea}
              preview={previewData}
              machinePos={isConnected ? machinePos : null}
            />
          )}

          {/* Right Contextual Inspector */}
          <InspectorPanel
            doc={doc}
            selectedIds={selectedIds}
            gcodeResult={gcodeResult}
            gcodeValidation={gcodeValidation}
            ports={ports}
            selectedPort={selectedPort}
            baudRate={baudRate}
            isConnected={isConnected}
            isRunning={workflowState !== 'idle'}
            isSimulated={isSimulated}
            serialLogs={serialLogs}
            onUpdateWorkArea={(w, h) => this.commitDocument({ ...doc, workArea: { width: w, height: h } })}
            onUpdateObject={this.handleUpdateObject}
            onAlignSelected={this.handleAlignSelected}
            onDuplicateSelected={this.handleDuplicateSelected}
            onDeleteSelected={this.handleDeleteSelected}
            onSelectProfile={(profileId) => {
              const prof = getProfileById(profileId);
              this.commitDocument({
                ...doc,
                profileId,
                workArea: { ...prof.workArea },
                plotConfig: { ...doc.plotConfig, feedRate: prof.defaultFeedRate, rapidRate: prof.defaultRapidRate },
              });
            }}
            onUpdatePlotConfig={(patch) => this.commitDocument({ ...doc, plotConfig: { ...doc.plotConfig, ...patch } })}
            onGenerateGCode={this.handleGenerateGCode}
            onExportGCode={() => gcodeResult && downloadTextFile(`${doc.name || 'plot'}.gcode`, gcodeResult.gcode)}
            onRefreshPorts={() => controller.listPorts()}
            onSelectPort={(port) => this.setState({ selectedPort: port })}
            onChangeBaudRate={(baud) => this.setState({ baudRate: baud })}
            onConnect={this.handleConnect}
            onDisconnect={this.handleDisconnect}
            onJog={this.handleJog}
            onPenUp={this.handlePenUp}
            onPenDown={this.handlePenDown}
            onHome={() => controller.command('homing')}
            onUnlock={this.handleUnlock}
            onFeedHold={() => controller.command('feedhold')}
            onResume={() => controller.command('cyclestart')}
            onStopJob={this.handleStopPlot}
            onSoftReset={this.handleSoftReset}
            onSendRawCommand={this.handleSendRawCommand}
            onInjectSimError={() => controller.command('sim:inject-error', 20)}
            onInjectSimDisconnect={() => controller.command('sim:inject-disconnect')}
            onExportLogsCsv={() => downloadTextFile('serial-diagnostics.csv', exportLogsToCsv(serialLogs), 'text/csv')}
          />
        </div>

        {/* Bottom Status Bar */}
        <footer className="gpp-statusbar">
          <div className="gpp-statusbar-group">
            <span>Cursor: X {cursorMm.x.toFixed(1)} Y {cursorMm.y.toFixed(1)} mm</span>
            <span>Bed: {doc.workArea.width} × {doc.workArea.height} mm</span>
            <span>Objects: {doc.objects.length}</span>
          </div>
          <div className="gpp-statusbar-group">
            {streamStatus.total > 0 && (
              <span>
                Stream: {streamStatus.received}/{streamStatus.total} lines ({Math.round((streamStatus.received / streamStatus.total) * 100)}%)
              </span>
            )}
            <span>MPos: X {machinePos.x.toFixed(2)} Y {machinePos.y.toFixed(2)} Z {machinePos.z.toFixed(2)}</span>
          </div>
        </footer>
      </div>
    );
  }
}
