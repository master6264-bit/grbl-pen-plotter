import React, { PureComponent } from 'react';

const formatDuration = (sec) => {
  const s = Math.max(0, Math.round(sec || 0));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
};

export default class PlotPreviewCanvas extends PureComponent {
  state = {
    zoom: 2.6,
    panX: 60,
    panY: 40,
    isPanning: false,
    panStart: null,
    showRapids: true,
    showDirections: true,
    isPlaying: false,
    playbackSpeed: 5,
    currentTimeSec: 0,
  };

  svgRef = null;

  rafId = null;

  lastTick = 0;

  componentDidMount() {
    this.fitToWorkspace();
  }

  componentWillUnmount() {
    this.stopPlayback();
  }

  componentDidUpdate(prevProps) {
    if (prevProps.preview !== this.props.preview) {
      this.stopPlayback();
      this.setState({ currentTimeSec: 0 });
    }
  }

  fitToWorkspace = () => {
    const { workArea } = this.props;
    if (!this.svgRef) {
      return;
    }
    const rect = this.svgRef.getBoundingClientRect();
    if (!rect.width || !rect.height) {
      return;
    }
    const pad = 48;
    const zx = (rect.width - pad * 2) / workArea.width;
    const zy = (rect.height - pad * 2) / workArea.height;
    const zoom = Math.max(0.5, Math.min(12, Math.min(zx, zy)));
    const panX = (rect.width - workArea.width * zoom) / 2;
    const panY = (rect.height - workArea.height * zoom) / 2;
    this.setState({ zoom, panX, panY });
  };

  togglePlayback = () => {
    if (this.state.isPlaying) {
      this.stopPlayback();
    } else {
      const total = (this.props.preview && this.props.preview.totalDurationSec) || 0;
      if (this.state.currentTimeSec >= total) {
        this.setState({ currentTimeSec: 0 });
      }
      this.lastTick = performance.now();
      this.setState({ isPlaying: true }, this.tickPlayback);
    }
  };

  stopPlayback = () => {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.state.isPlaying) {
      this.setState({ isPlaying: false });
    }
  };

  tickPlayback = () => {
    if (!this.state.isPlaying) {
      return;
    }
    const now = performance.now();
    const dt = ((now - this.lastTick) / 1000) * this.state.playbackSpeed;
    this.lastTick = now;

    const total = (this.props.preview && this.props.preview.totalDurationSec) || 0;
    const nextTime = Math.min(total, this.state.currentTimeSec + dt);
    this.setState({ currentTimeSec: nextTime });

    if (nextTime >= total) {
      this.stopPlayback();
      return;
    }
    this.rafId = requestAnimationFrame(this.tickPlayback);
  };

  stepSegment = (delta) => {
    this.stopPlayback();
    const segments = (this.props.preview && this.props.preview.segments) || [];
    if (segments.length === 0) {
      return;
    }
    const { currentTimeSec } = this.state;
    let idx = segments.findIndex((s) => s.endTimeSec > currentTimeSec);
    if (idx < 0) {
      idx = segments.length - 1;
    }
    const targetIdx = Math.max(0, Math.min(segments.length - 1, idx + delta));
    this.setState({ currentTimeSec: segments[targetIdx].endTimeSec });
  };

  getSimulatedHeadPosition() {
    const segments = (this.props.preview && this.props.preview.segments) || [];
    const t = this.state.currentTimeSec;
    if (segments.length === 0) {
      return { x: 0, y: 0, penDown: false };
    }

    let penDown = false;
    for (const seg of segments) {
      if (seg.type === 'penDown' && seg.startTimeSec <= t) {
        penDown = true;
      }
      if (seg.type === 'penUp' && seg.startTimeSec <= t) {
        penDown = false;
      }
      if (t >= seg.startTimeSec && t <= seg.endTimeSec) {
        const dur = seg.endTimeSec - seg.startTimeSec;
        const frac = dur > 1e-6 ? (t - seg.startTimeSec) / dur : 1;
        return {
          x: seg.from.x + (seg.to.x - seg.from.x) * frac,
          y: seg.from.y + (seg.to.y - seg.from.y) * frac,
          penDown: seg.type === 'draw',
        };
      }
    }
    const last = segments[segments.length - 1];
    return { x: last.to.x, y: last.to.y, penDown };
  }

  handleWheel = (e) => {
    e.preventDefault();
    if (!this.svgRef) {
      return;
    }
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

  renderDirectionArrow(seg, height, key) {
    const dx = seg.to.x - seg.from.x;
    const dy = -(seg.to.y - seg.from.y);
    const len = Math.hypot(dx, dy);
    if (len < 6) {
      return null;
    }
    const mx = (seg.from.x + seg.to.x) / 2;
    const my = height - (seg.from.y + seg.to.y) / 2;
    const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
    return (
      <polygon
        key={key}
        points="-1.6,-1 1.6,0 -1.6,1"
        fill={seg.type === 'rapid' ? '#f59e0b' : '#38bdf8'}
        transform={`translate(${mx}, ${my}) rotate(${angle})`}
        opacity={0.85}
      />
    );
  }

  render() {
    const { workArea, preview, machinePos } = this.props;
    const { zoom, panX, panY, showRapids, showDirections, isPlaying, playbackSpeed, currentTimeSec } = this.state;
    const { width, height } = workArea;
    const segments = (preview && preview.segments) || [];
    const totalDurationSec = (preview && preview.totalDurationSec) || 0;
    const simHead = this.getSimulatedHeadPosition();

    return (
      <div className="gpp-canvas-wrap">
        <div style={{ flex: 1, position: 'relative', overflow: 'hidden' }}>
          <svg
            ref={(el) => {
              this.svgRef = el;
            }}
            className="gpp-canvas-svg"
            onWheel={this.handleWheel}
            onMouseDown={(e) => this.setState({ isPanning: true, panStart: { x: e.clientX, y: e.clientY, panX, panY } })}
            onMouseMove={(e) => {
              if (!this.state.isPanning || !this.state.panStart) {
                return;
              }
              this.setState({
                panX: this.state.panStart.panX + (e.clientX - this.state.panStart.x),
                panY: this.state.panStart.panY + (e.clientY - this.state.panStart.y),
              });
            }}
            onMouseUp={() => this.setState({ isPanning: false, panStart: null })}
          >
            <g transform={`translate(${panX}, ${panY}) scale(${zoom})`}>
              <rect x={0} y={0} width={width} height={height} fill="#121418" stroke="#3a404c" strokeWidth={0.5} />

              {/* Rapid & Draw Segments */}
              {segments.map((seg, i) => {
                if (seg.type !== 'rapid' && seg.type !== 'draw') {
                  return null;
                }
                if (seg.type === 'rapid' && !showRapids) {
                  return null;
                }
                const played = seg.startTimeSec <= currentTimeSec;
                const isRapid = seg.type === 'rapid';
                let segStroke = played ? '#38bdf8' : '#334155';
                let segOpacity = played ? 1 : 0.55;
                if (isRapid) {
                  segStroke = '#f59e0b';
                  segOpacity = 0.65;
                }
                return (
                  <g key={i}>
                    <line
                      x1={seg.from.x}
                      y1={height - seg.from.y}
                      x2={seg.to.x}
                      y2={height - seg.to.y}
                      stroke={segStroke}
                      strokeWidth={isRapid ? 0.28 : 0.45}
                      strokeDasharray={isRapid ? '1.5 1.2' : undefined}
                      opacity={segOpacity}
                    />
                    {showDirections && this.renderDirectionArrow(seg, height, `arr_${i}`)}
                  </g>
                );
              })}

              {/* Playback Head Indicator */}
              {segments.length > 0 && (
                <g transform={`translate(${simHead.x}, ${height - simHead.y})`}>
                  <circle
                    cx={0}
                    cy={0}
                    r={2.2}
                    fill={simHead.penDown ? '#38bdf8' : 'none'}
                    stroke={simHead.penDown ? '#ffffff' : '#f59e0b'}
                    strokeWidth={0.5}
                  />
                </g>
              )}

              {/* Live Machine Position */}
              {machinePos && (
                <g transform={`translate(${machinePos.x}, ${height - machinePos.y})`}>
                  <circle cx={0} cy={0} r={3} fill="none" stroke="#10b981" strokeWidth={0.5} />
                  <line x1={-4.5} y1={0} x2={4.5} y2={0} stroke="#10b981" strokeWidth={0.45} />
                  <line x1={0} y1={-4.5} x2={0} y2={4.5} stroke="#10b981" strokeWidth={0.45} />
                </g>
              )}
            </g>
          </svg>

          {segments.length === 0 && (
            <div className="gpp-empty-state">
              <h3>No G-Code Generated Yet</h3>
              <p>Draw or import artwork, then click &quot;Generate G-Code&quot; in the top bar or Plot & G-Code tab to preview toolpaths.</p>
            </div>
          )}

          <div className="gpp-canvas-overlay-controls">
            <button type="button" className="gpp-btn" onClick={this.fitToWorkspace}>Fit</button>
            <button type="button" className="gpp-btn" onClick={() => this.setState((p) => ({ showRapids: !p.showRapids }))}>
              Rapids: {showRapids ? 'On' : 'Off'}
            </button>
            <button type="button" className="gpp-btn" onClick={() => this.setState((p) => ({ showDirections: !p.showDirections }))}>
              Arrows: {showDirections ? 'On' : 'Off'}
            </button>
          </div>
        </div>

        {/* Step-by-Step Playback Bar */}
        <div className="gpp-playback-bar">
          <button type="button" className="gpp-btn" onClick={() => this.stepSegment(-1)} disabled={segments.length === 0}>
            ◀ Step
          </button>
          <button type="button" className="gpp-btn gpp-btn-primary" onClick={this.togglePlayback} disabled={segments.length === 0}>
            {isPlaying ? 'Pause' : 'Play'}
          </button>
          <button type="button" className="gpp-btn" onClick={() => this.stepSegment(1)} disabled={segments.length === 0}>
            Step ▶
          </button>
          <input
            type="range"
            className="gpp-playback-slider"
            min={0}
            max={Math.max(0.1, totalDurationSec)}
            step={0.05}
            value={currentTimeSec}
            onChange={(e) => {
              this.stopPlayback();
              this.setState({ currentTimeSec: parseFloat(e.target.value) });
            }}
          />
          <select
            className="gpp-select"
            style={{ width: '68px' }}
            value={playbackSpeed}
            onChange={(e) => this.setState({ playbackSpeed: Number(e.target.value) })}
          >
            <option value={1}>1x</option>
            <option value={5}>5x</option>
            <option value={20}>20x</option>
          </select>
          <span style={{ fontFamily: 'var(--gpp-font-mono)', fontSize: '11px', minWidth: '88px', textAlign: 'right' }}>
            {formatDuration(currentTimeSec)} / {formatDuration(totalDurationSec)}
          </span>
        </div>
      </div>
    );
  }
}
