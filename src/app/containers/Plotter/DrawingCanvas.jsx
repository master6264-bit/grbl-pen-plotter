import React, { PureComponent } from 'react';
import {
  generateObjectId,
  getObjectBounds,
  objectToPolylines,
} from 'app/plotter/drawing/DocumentModel';
import { pointNearPolylines } from 'app/plotter/drawing/Geometry';

export default class DrawingCanvas extends PureComponent {
  state = {
    zoom: 2.6, // pixels per mm
    panX: 60,
    panY: 40,
    cursorMm: { x: 0, y: 0 },
    isPanning: false,
    panStart: null,
    dragMode: null, // 'move' | 'draw'
    dragStartMm: null,
    draftPoints: [],
    draftRect: null,
    draftCircle: null,
  };

  svgRef = null;

  componentDidMount() {
    this.fitToWorkspace();
  }

  fitToWorkspace = () => {
    const { doc } = this.props;
    if (!this.svgRef) return;
    const rect = this.svgRef.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const pad = 48;
    const zx = (rect.width - pad * 2) / doc.workArea.width;
    const zy = (rect.height - pad * 2) / doc.workArea.height;
    const zoom = Math.max(0.5, Math.min(12, Math.min(zx, zy)));
    const panX = (rect.width - doc.workArea.width * zoom) / 2;
    const panY = (rect.height - doc.workArea.height * zoom) / 2;
    this.setState({ zoom, panX, panY });
  };

  screenToMm = (clientX, clientY) => {
    if (!this.svgRef) return { x: 0, y: 0 };
    const rect = this.svgRef.getBoundingClientRect();
    const { zoom, panX, panY } = this.state;
    const { doc } = this.props;
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    // Y-up in mm: bottom of workArea is panY + workArea.height * zoom
    const x = (sx - panX) / zoom;
    const y = doc.workArea.height - (sy - panY) / zoom;
    return { x, y };
  };

  mmToSvg = (pt) => {
    const { doc } = this.props;
    return { x: pt.x, y: doc.workArea.height - pt.y };
  };

  handleWheel = (e) => {
    e.preventDefault();
    if (!this.svgRef) return;
    const rect = this.svgRef.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    this.setState((prev) => {
      const nextZoom = Math.max(0.3, Math.min(20, prev.zoom * factor));
      const ratio = nextZoom / prev.zoom;
      return {
        zoom: nextZoom,
        panX: mx - (mx - prev.panX) * ratio,
        panY: my - (my - prev.panY) * ratio,
      };
    });
  };

  handleMouseDown = (e) => {
    const { tool, doc, selectedIds, onSelectIds, onAddObject, onCursorMove } = this.props;
    const mm = this.screenToMm(e.clientX, e.clientY);
    if (onCursorMove) onCursorMove(mm);

    if (e.button === 1 || tool === 'pan' || e.altKey) {
      this.setState({
        isPanning: true,
        panStart: { x: e.clientX, y: e.clientY, panX: this.state.panX, panY: this.state.panY },
      });
      return;
    }

    if (tool === 'select') {
      // Hit test objects in reverse draw order
      const hit = [...doc.objects].reverse().find((obj) => {
        const polys = objectToPolylines(obj);
        return pointNearPolylines(mm, polys, Math.max(3, 6 / this.state.zoom));
      });
      if (hit) {
        if (e.shiftKey) {
          const exists = selectedIds.includes(hit.id);
          onSelectIds(exists ? selectedIds.filter((id) => id !== hit.id) : [...selectedIds, hit.id]);
        } else {
          if (!selectedIds.includes(hit.id)) {
            onSelectIds([hit.id]);
          }
          this.setState({ dragMode: 'move', dragStartMm: mm });
        }
      } else {
        onSelectIds([]);
      }
      return;
    }

    if (tool === 'text') {
      onAddObject({
        id: generateObjectId('text'),
        type: 'text',
        name: 'Text',
        text: 'PLOTTER',
        x: Math.round(mm.x * 10) / 10,
        y: Math.round(mm.y * 10) / 10,
        fontSize: 14,
      });
      return;
    }

    if (tool === 'polyline') {
      this.setState((prev) => ({
        dragMode: 'polyline',
        draftPoints: [...prev.draftPoints, mm],
      }));
      return;
    }

    if (tool === 'line' || tool === 'freehand') {
      this.setState({ dragMode: tool, dragStartMm: mm, draftPoints: [mm] });
    } else if (tool === 'rect') {
      this.setState({ dragMode: 'rect', dragStartMm: mm, draftRect: { x: mm.x, y: mm.y, width: 0, height: 0 } });
    } else if (tool === 'circle') {
      this.setState({ dragMode: 'circle', dragStartMm: mm, draftCircle: { cx: mm.x, cy: mm.y, rx: 0 } });
    }
  };

  handleMouseMove = (e) => {
    const mm = this.screenToMm(e.clientX, e.clientY);
    this.setState({ cursorMm: mm });
    if (this.props.onCursorMove) this.props.onCursorMove(mm);

    if (this.state.isPanning && this.state.panStart) {
      const { x, y, panX, panY } = this.state.panStart;
      this.setState({
        panX: panX + (e.clientX - x),
        panY: panY + (e.clientY - y),
      });
      return;
    }

    const { dragMode, dragStartMm } = this.state;
    if (!dragMode || !dragStartMm) return;

    if (dragMode === 'move') {
      const dx = mm.x - dragStartMm.x;
      const dy = mm.y - dragStartMm.y;
      if (Math.hypot(dx, dy) > 0.2) {
        this.props.onMoveSelected(dx, dy, false);
        this.setState({ dragStartMm: mm });
      }
    } else if (dragMode === 'line') {
      this.setState({ draftPoints: [dragStartMm, mm] });
    } else if (dragMode === 'freehand') {
      this.setState((prev) => ({ draftPoints: [...prev.draftPoints, mm] }));
    } else if (dragMode === 'rect') {
      this.setState({
        draftRect: {
          x: Math.min(dragStartMm.x, mm.x),
          y: Math.min(dragStartMm.y, mm.y),
          width: Math.abs(mm.x - dragStartMm.x),
          height: Math.abs(mm.y - dragStartMm.y),
        },
      });
    } else if (dragMode === 'circle') {
      const rx = Math.hypot(mm.x - dragStartMm.x, mm.y - dragStartMm.y);
      this.setState({ draftCircle: { cx: dragStartMm.x, cy: dragStartMm.y, rx } });
    }
  };

  handleMouseUp = () => {
    if (this.state.isPanning) {
      this.setState({ isPanning: false, panStart: null });
      return;
    }

    const { dragMode, draftPoints, draftRect, draftCircle } = this.state;
    const { onAddObject, onCommitMove } = this.props;

    if (dragMode === 'move') {
      if (onCommitMove) onCommitMove();
      this.setState({ dragMode: null, dragStartMm: null });
      return;
    }

    if (dragMode === 'polyline') {
      return; // Finalized on double-click
    }

    if (dragMode === 'line' && draftPoints.length === 2) {
      const [a, b] = draftPoints;
      if (Math.hypot(b.x - a.x, b.y - a.y) > 0.5) {
        onAddObject({ id: generateObjectId('line'), type: 'line', name: 'Line', x1: a.x, y1: a.y, x2: b.x, y2: b.y });
      }
    } else if (dragMode === 'freehand' && draftPoints.length >= 2) {
      onAddObject({ id: generateObjectId('free'), type: 'freehand', name: 'Freehand', points: draftPoints });
    } else if (dragMode === 'rect' && draftRect && draftRect.width > 0.5 && draftRect.height > 0.5) {
      onAddObject({ id: generateObjectId('rect'), type: 'rect', name: 'Rectangle', ...draftRect });
    } else if (dragMode === 'circle' && draftCircle && draftCircle.rx > 0.5) {
      onAddObject({ id: generateObjectId('circle'), type: 'circle', name: 'Circle', ...draftCircle });
    }

    this.setState({
      dragMode: null,
      dragStartMm: null,
      draftPoints: [],
      draftRect: null,
      draftCircle: null,
    });
  };

  handleDoubleClick = () => {
    if (this.state.dragMode === 'polyline' && this.state.draftPoints.length >= 2) {
      this.props.onAddObject({
        id: generateObjectId('poly'),
        type: 'polyline',
        name: 'Polyline',
        points: this.state.draftPoints,
      });
      this.setState({ dragMode: null, draftPoints: [] });
    }
  };

  renderGrid(width, height) {
    const lines = [];
    for (let x = 0; x <= width; x += 10) {
      const major = x % 50 === 0;
      lines.push(
        <line
          key={`gx_${x}`}
          x1={x}
          y1={0}
          x2={x}
          y2={height}
          stroke={major ? '#2a2f38' : '#1b1e24'}
          strokeWidth={major ? 0.35 : 0.2}
        />
      );
    }
    for (let y = 0; y <= height; y += 10) {
      const major = y % 50 === 0;
      lines.push(
        <line
          key={`gy_${y}`}
          x1={0}
          y1={y}
          x2={width}
          y2={y}
          stroke={major ? '#2a2f38' : '#1b1e24'}
          strokeWidth={major ? 0.35 : 0.2}
        />
      );
    }
    return lines;
  }

  render() {
    const { doc, selectedIds, machinePos, onTriggerSvgImport, onTriggerPngImport } = this.props;
    const { zoom, panX, panY, draftPoints, draftRect, draftCircle } = this.state;
    const { width, height } = doc.workArea;

    const toPathD = (pts) => pts.map((p, i) => {
      const sp = this.mmToSvg(p);
      return `${i === 0 ? 'M' : 'L'} ${sp.x.toFixed(3)} ${sp.y.toFixed(3)}`;
    }).join(' ');

    return (
      <div className="gpp-canvas-wrap">
        <svg
          ref={(el) => { this.svgRef = el; }}
          className="gpp-canvas-svg"
          onWheel={this.handleWheel}
          onMouseDown={this.handleMouseDown}
          onMouseMove={this.handleMouseMove}
          onMouseUp={this.handleMouseUp}
          onDoubleClick={this.handleDoubleClick}
        >
          <g transform={`translate(${panX}, ${panY}) scale(${zoom})`}>
            {/* Work Area Background */}
            <rect x={0} y={0} width={width} height={height} fill="#121418" stroke="#3a404c" strokeWidth={0.5} />

            {/* Millimeter Grid */}
            {this.renderGrid(width, height)}

            {/* Origin Crosshair (0,0 at bottom-left) */}
            <circle cx={0} cy={height} r={1.8} fill="#3b82f6" />
            <line x1={0} y1={height} x2={12} y2={height} stroke="#ef4444" strokeWidth={0.6} />
            <line x1={0} y1={height} x2={0} y2={height - 12} stroke="#10b981" strokeWidth={0.6} />

            {/* Document Objects */}
            {doc.objects.map((obj) => {
              const polys = objectToPolylines(obj);
              const isSelected = selectedIds.includes(obj.id);
              const bounds = isSelected ? getObjectBounds(obj) : null;
              return (
                <g key={obj.id}>
                  {polys.map((poly, idx) => (
                    <path
                      key={idx}
                      d={toPathD(poly)}
                      fill="none"
                      stroke={isSelected ? '#38bdf8' : '#e5e7eb'}
                      strokeWidth={isSelected ? 0.6 : 0.4}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  ))}
                  {isSelected && bounds && bounds.width >= 0 && (
                    <rect
                      x={bounds.minX - 1}
                      y={height - bounds.maxY - 1}
                      width={Math.max(2, bounds.width + 2)}
                      height={Math.max(2, bounds.height + 2)}
                      fill="none"
                      stroke="#3b82f6"
                      strokeWidth={0.35}
                      strokeDasharray="1.5 1.5"
                    />
                  )}
                </g>
              );
            })}

            {/* Draft Geometry */}
            {draftPoints.length >= 2 && (
              <path d={toPathD(draftPoints)} fill="none" stroke="#38bdf8" strokeWidth={0.5} strokeDasharray="1.5 1" />
            )}
            {draftRect && (
              <rect
                x={draftRect.x}
                y={height - draftRect.y - draftRect.height}
                width={draftRect.width}
                height={draftRect.height}
                fill="none"
                stroke="#38bdf8"
                strokeWidth={0.5}
                strokeDasharray="1.5 1"
              />
            )}
            {draftCircle && (
              <circle
                cx={draftCircle.cx}
                cy={height - draftCircle.cy}
                r={draftCircle.rx}
                fill="none"
                stroke="#38bdf8"
                strokeWidth={0.5}
                strokeDasharray="1.5 1"
              />
            )}

            {/* Live Machine Position Crosshair */}
            {machinePos && (
              <g transform={`translate(${machinePos.x}, ${height - machinePos.y})`}>
                <circle cx={0} cy={0} r={2.5} fill="none" stroke="#10b981" strokeWidth={0.5} />
                <line x1={-4} y1={0} x2={4} y2={0} stroke="#10b981" strokeWidth={0.4} />
                <line x1={0} y1={-4} x2={0} y2={4} stroke="#10b981" strokeWidth={0.4} />
              </g>
            )}
          </g>
        </svg>

        {doc.objects.length === 0 && (
          <div className="gpp-empty-state">
            <h3>Empty Plotter Workspace</h3>
            <p>
              Import an SVG or PNG drawing, or use the left tool rail to draw lines, shapes, freehand paths, or vector text.
            </p>
            <div style={{ display: 'flex', gap: '8px', justifyContent: 'center' }}>
              <button type="button" className="gpp-btn gpp-btn-primary" onClick={onTriggerSvgImport}>
                Import SVG
              </button>
              <button type="button" className="gpp-btn" onClick={onTriggerPngImport}>
                Import PNG
              </button>
            </div>
          </div>
        )}

        <div className="gpp-canvas-overlay-controls">
          <button type="button" className="gpp-btn" onClick={this.fitToWorkspace}>
            Fit ({width}×{height}mm)
          </button>
          <button type="button" className="gpp-btn" onClick={() => this.setState((p) => ({ zoom: Math.min(20, p.zoom * 1.25) }))}>
            +
          </button>
          <button type="button" className="gpp-btn" onClick={() => this.setState((p) => ({ zoom: Math.max(0.3, p.zoom * 0.8) }))}>
            −
          </button>
        </div>
      </div>
    );
  }
}
