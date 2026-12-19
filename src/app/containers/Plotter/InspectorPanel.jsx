import React, { PureComponent } from 'react';
import { DEFAULT_CONTROLLER_PROFILES, getProfileById } from 'app/plotter/profiles/ControllerProfile';
import { getObjectBounds } from 'app/plotter/drawing/DocumentModel';

export default class InspectorPanel extends PureComponent {
  state = {
    activeTab: 'properties', // 'properties' | 'gcode' | 'control' | 'device'
    jogStepMm: 10,
    jogFeedRate: 600,
    mdiInput: '',
  };

  renderPropertiesTab() {
    const { doc, selectedIds, onUpdateObject, onAlignSelected, onDuplicateSelected, onDeleteSelected } = this.props;
    const selectedObj = selectedIds.length === 1 ? doc.objects.find((o) => o.id === selectedIds[0]) : null;

    if (selectedIds.length === 0) {
      return (
        <div className="gpp-section">
          <div className="gpp-section-title">Workspace</div>
          <div className="gpp-field-grid">
            <div className="gpp-field">
              <label>Width (mm)</label>
              <input
                className="gpp-input"
                type="number"
                value={doc.workArea.width}
                onChange={(e) => this.props.onUpdateWorkArea(Number(e.target.value) || 200, doc.workArea.height)}
              />
            </div>
            <div className="gpp-field">
              <label>Height (mm)</label>
              <input
                className="gpp-input"
                type="number"
                value={doc.workArea.height}
                onChange={(e) => this.props.onUpdateWorkArea(doc.workArea.width, Number(e.target.value) || 200)}
              />
            </div>
          </div>
          <div className="gpp-note-box">
            Select an object on the canvas to inspect geometry, transform, or alignment.
          </div>
        </div>
      );
    }

    const bounds = selectedObj ? getObjectBounds(selectedObj) : null;
    const tf = (selectedObj && selectedObj.transform) || { tx: 0, ty: 0, rotationDeg: 0, sx: 1, sy: 1 };

    return (
      <div>
        {selectedObj && (
          <div className="gpp-section">
            <div className="gpp-section-title">Object: {selectedObj.name || selectedObj.type}</div>
            <div className="gpp-field-grid">
              <div className="gpp-field">
                <label>X Offset (mm)</label>
                <input
                  className="gpp-input"
                  type="number"
                  step="0.5"
                  value={Number((tf.tx || 0).toFixed(2))}
                  onChange={(e) => onUpdateObject(selectedObj.id, { transform: { ...tf, tx: parseFloat(e.target.value) || 0 } })}
                />
              </div>
              <div className="gpp-field">
                <label>Y Offset (mm)</label>
                <input
                  className="gpp-input"
                  type="number"
                  step="0.5"
                  value={Number((tf.ty || 0).toFixed(2))}
                  onChange={(e) => onUpdateObject(selectedObj.id, { transform: { ...tf, ty: parseFloat(e.target.value) || 0 } })}
                />
              </div>
              <div className="gpp-field">
                <label>Rotation (deg)</label>
                <input
                  className="gpp-input"
                  type="number"
                  step="5"
                  value={Number((tf.rotationDeg || 0).toFixed(1))}
                  onChange={(e) => onUpdateObject(selectedObj.id, { transform: { ...tf, rotationDeg: parseFloat(e.target.value) || 0 } })}
                />
              </div>
              <div className="gpp-field">
                <label>Scale</label>
                <input
                  className="gpp-input"
                  type="number"
                  step="0.1"
                  min="0.05"
                  value={Number((tf.sx != null ? tf.sx : 1).toFixed(2))}
                  onChange={(e) => {
                    const s = Math.max(0.05, parseFloat(e.target.value) || 1);
                    onUpdateObject(selectedObj.id, { transform: { ...tf, sx: s, sy: s } });
                  }}
                />
              </div>
            </div>

            {selectedObj.type === 'text' && (
              <div className="gpp-field-grid">
                <div className="gpp-field">
                  <label>Text</label>
                  <input
                    className="gpp-input"
                    type="text"
                    value={selectedObj.text || ''}
                    onChange={(e) => onUpdateObject(selectedObj.id, { text: e.target.value })}
                  />
                </div>
                <div className="gpp-field">
                  <label>Font Size (mm)</label>
                  <input
                    className="gpp-input"
                    type="number"
                    min="2"
                    value={selectedObj.fontSize || 12}
                    onChange={(e) => onUpdateObject(selectedObj.id, { fontSize: Math.max(2, parseFloat(e.target.value) || 12) })}
                  />
                </div>
              </div>
            )}

            {bounds && (
              <div className="gpp-stat-row">
                <span>Bounds</span>
                <span className="gpp-stat-val">{bounds.width.toFixed(1)} × {bounds.height.toFixed(1)} mm</span>
              </div>
            )}
          </div>
        )}

        <div className="gpp-section">
          <div className="gpp-section-title">Alignment & Actions</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
            <button type="button" className="gpp-btn" onClick={() => onAlignSelected('left')}>Left</button>
            <button type="button" className="gpp-btn" onClick={() => onAlignSelected('center-x')}>Center X</button>
            <button type="button" className="gpp-btn" onClick={() => onAlignSelected('right')}>Right</button>
            <button type="button" className="gpp-btn" onClick={() => onAlignSelected('bottom')}>Bottom</button>
            <button type="button" className="gpp-btn" onClick={() => onAlignSelected('top')}>Top</button>
            <button type="button" className="gpp-btn" onClick={() => onAlignSelected('center-workspace')}>Center Bed</button>
          </div>
          <div style={{ display: 'flex', gap: '6px', marginTop: '6px' }}>
            <button type="button" className="gpp-btn" style={{ flex: 1 }} onClick={onDuplicateSelected}>Duplicate</button>
            <button type="button" className="gpp-btn gpp-btn-danger" style={{ flex: 1 }} onClick={onDeleteSelected}>Delete</button>
          </div>
        </div>
      </div>
    );
  }

  renderGCodeTab() {
    const { doc, gcodeResult, gcodeValidation, onUpdatePlotConfig, onSelectProfile, onGenerateGCode, onExportGCode } = this.props;
    const profile = getProfileById(doc.profileId);
    const cfg = doc.plotConfig || {};
    const stats = gcodeResult && gcodeResult.stats;

    return (
      <div>
        <div className="gpp-section">
          <div className="gpp-section-title">Controller Profile</div>
          <select
            className="gpp-select"
            value={doc.profileId}
            onChange={(e) => onSelectProfile(e.target.value)}
          >
            {DEFAULT_CONTROLLER_PROFILES.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
          <div className="gpp-note-box">
            <strong>Pen Mode:</strong> {profile.penMode} ({profile.penUpCommand} / {profile.penDownCommand})
            <br />
            {profile.hardwareNotes[0]}
          </div>
        </div>

        <div className="gpp-section">
          <div className="gpp-section-title">Plotting Parameters</div>
          <div className="gpp-field-grid">
            <div className="gpp-field">
              <label>Draw Feed (mm/min)</label>
              <input
                className="gpp-input"
                type="number"
                value={cfg.feedRate || 500}
                onChange={(e) => onUpdatePlotConfig({ feedRate: Number(e.target.value) || 500 })}
              />
            </div>
            <div className="gpp-field">
              <label>Rapid Feed (mm/min)</label>
              <input
                className="gpp-input"
                type="number"
                value={cfg.rapidRate || 800}
                onChange={(e) => onUpdatePlotConfig({ rapidRate: Number(e.target.value) || 800 })}
              />
            </div>
            <div className="gpp-field">
              <label>Origin X (mm)</label>
              <input
                className="gpp-input"
                type="number"
                value={cfg.originOffsetX || 0}
                onChange={(e) => onUpdatePlotConfig({ originOffsetX: Number(e.target.value) || 0 })}
              />
            </div>
            <div className="gpp-field">
              <label>Origin Y (mm)</label>
              <input
                className="gpp-input"
                type="number"
                value={cfg.originOffsetY || 0}
                onChange={(e) => onUpdatePlotConfig({ originOffsetY: Number(e.target.value) || 0 })}
              />
            </div>
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11.5px', color: 'var(--gpp-text-secondary)' }}>
            <input
              type="checkbox"
              checked={cfg.optimizeOrder !== false}
              onChange={(e) => onUpdatePlotConfig({ optimizeOrder: e.target.checked })}
            />
            Optimize plotting order (minimize pen-up travel)
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11.5px', color: 'var(--gpp-text-secondary)' }}>
            <input
              type="checkbox"
              checked={cfg.returnHome !== false}
              onChange={(e) => onUpdatePlotConfig({ returnHome: e.target.checked })}
            />
            Return to (0, 0) at end of plot
          </label>
          <div style={{ display: 'flex', gap: '6px' }}>
            <button type="button" className="gpp-btn gpp-btn-primary" style={{ flex: 1 }} onClick={onGenerateGCode}>
              Generate G-Code
            </button>
            <button type="button" className="gpp-btn" onClick={onExportGCode} disabled={!gcodeResult}>
              Export .gcode
            </button>
          </div>
        </div>

        {stats && (
          <div className="gpp-section">
            <div className="gpp-section-title">G-Code Summary</div>
            <div className="gpp-stat-row"><span>Paths / Pen Lifts</span><span className="gpp-stat-val">{stats.pathCount} / {stats.penLifts}</span></div>
            <div className="gpp-stat-row"><span>Draw Distance</span><span className="gpp-stat-val">{stats.drawDistanceMm.toFixed(1)} mm</span></div>
            <div className="gpp-stat-row"><span>Rapid Travel</span><span className="gpp-stat-val">{stats.rapidDistanceMm.toFixed(1)} mm</span></div>
            <div className="gpp-stat-row"><span>Work Area Check</span><span className="gpp-stat-val" style={{ color: stats.withinBounds ? 'var(--gpp-ok)' : 'var(--gpp-err)' }}>{stats.withinBounds ? 'Within Bounds' : `${stats.outOfBoundsPoints} pts outside`}</span></div>
            <div className="gpp-stat-row"><span>GRBL Syntax Check</span><span className="gpp-stat-val" style={{ color: (!gcodeValidation || gcodeValidation.valid) ? 'var(--gpp-ok)' : 'var(--gpp-warn)' }}>{(!gcodeValidation || gcodeValidation.valid) ? 'Valid GRBL 1.1' : `${gcodeValidation.unsupportedCommands.length} unsupported`}</span></div>
            <div className="gpp-mono-box" style={{ marginTop: '6px' }}>
              {gcodeResult.gcode.split('\n').slice(0, 60).join('\n')}
              {gcodeResult.lines.length > 60 ? `\n... (${gcodeResult.lines.length - 60} more lines)` : ''}
            </div>
          </div>
        )}
      </div>
    );
  }

  renderControlTab() {
    const { isConnected, isRunning, doc, onJog, onPenUp, onPenDown, onHome, onUnlock, onFeedHold, onResume, onStopJob, onSoftReset, onSendRawCommand } = this.props;
    const { jogStepMm, jogFeedRate, mdiInput } = this.state;
    const profile = getProfileById(doc.profileId);
    const motionDisabled = !isConnected || isRunning;

    return (
      <div>
        <div className="gpp-section">
          <div className="gpp-section-title">Manual Jogging (X / Y)</div>
          <div className="gpp-field-grid">
            <div className="gpp-field">
              <label>Step (mm)</label>
              <select className="gpp-select" value={jogStepMm} onChange={(e) => this.setState({ jogStepMm: Number(e.target.value) })}>
                <option value={0.1}>0.1 mm</option>
                <option value={1}>1 mm</option>
                <option value={10}>10 mm</option>
                <option value={50}>50 mm</option>
              </select>
            </div>
            <div className="gpp-field">
              <label>Jog Feed (mm/min)</label>
              <input className="gpp-input" type="number" value={jogFeedRate} onChange={(e) => this.setState({ jogFeedRate: Number(e.target.value) || 500 })} />
            </div>
          </div>
          <div className="gpp-jog-grid">
            <div />
            <button type="button" className="gpp-btn gpp-jog-btn" disabled={motionDisabled} onClick={() => onJog(0, jogStepMm, jogFeedRate)}>Y+</button>
            <div />
            <button type="button" className="gpp-btn gpp-jog-btn" disabled={motionDisabled} onClick={() => onJog(-jogStepMm, 0, jogFeedRate)}>X−</button>
            <button type="button" className="gpp-btn gpp-jog-btn" disabled={motionDisabled} onClick={() => onSendRawCommand('G92 X0 Y0')}>Zero</button>
            <button type="button" className="gpp-btn gpp-jog-btn" disabled={motionDisabled} onClick={() => onJog(jogStepMm, 0, jogFeedRate)}>X+</button>
            <div />
            <button type="button" className="gpp-btn gpp-jog-btn" disabled={motionDisabled} onClick={() => onJog(0, -jogStepMm, jogFeedRate)}>Y−</button>
            <div />
          </div>
        </div>

        <div className="gpp-section">
          <div className="gpp-section-title">Pen Mechanism</div>
          <div style={{ display: 'flex', gap: '6px' }}>
            <button type="button" className="gpp-btn" style={{ flex: 1 }} disabled={motionDisabled} onClick={onPenUp}>Pen Up ({profile.penUpCommand})</button>
            <button type="button" className="gpp-btn" style={{ flex: 1 }} disabled={motionDisabled} onClick={onPenDown}>Pen Down ({profile.penDownCommand})</button>
          </div>
        </div>

        <div className="gpp-section">
          <div className="gpp-section-title">Machine State & Safety</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
            <button type="button" className="gpp-btn" disabled={motionDisabled || !profile.homingSupported} title={profile.homingSupported ? 'Home ($H)' : 'Homing disabled in profile (no endstops)'} onClick={onHome}>
              Home ($H)
            </button>
            <button type="button" className="gpp-btn" disabled={!isConnected} onClick={onUnlock}>Unlock ($X)</button>
            <button type="button" className="gpp-btn gpp-btn-warn" disabled={!isConnected} onClick={onFeedHold}>Feed Hold (!)</button>
            <button type="button" className="gpp-btn" disabled={!isConnected} onClick={onResume}>Cycle Start (~)</button>
            <button type="button" className="gpp-btn gpp-btn-danger" disabled={!isConnected} onClick={onStopJob}>Stop Stream</button>
            <button type="button" className="gpp-btn gpp-btn-danger" disabled={!isConnected} onClick={onSoftReset}>Soft Reset (Ctrl-X)</button>
          </div>
          <div className="gpp-note-box">
            Software Stop / Ctrl-X Soft Reset are firmware commands, not a physical hardware Emergency Stop (E-Stop).
          </div>
        </div>

        <div className="gpp-section">
          <div className="gpp-section-title">Manual Command (MDI)</div>
          <form
            style={{ display: 'flex', gap: '6px' }}
            onSubmit={(e) => {
              e.preventDefault();
              if (mdiInput.trim() && isConnected) {
                onSendRawCommand(mdiInput.trim());
                this.setState({ mdiInput: '' });
              }
            }}
          >
            <input
              className="gpp-input"
              placeholder="e.g. G0 X10 Y10 or $$"
              value={mdiInput}
              onChange={(e) => this.setState({ mdiInput: e.target.value })}
            />
            <button
              type="button"
              className="gpp-btn"
              disabled={!isConnected}
              onClick={() => {
                if (mdiInput.trim()) {
                  onSendRawCommand(mdiInput.trim());
                  this.setState({ mdiInput: '' });
                }
              }}
            >
              Send
            </button>
          </form>
        </div>
      </div>
    );
  }

  renderDeviceTab() {
    const {
      ports,
      selectedPort,
      baudRate,
      isConnected,
      isSimulated,
      serialLogs,
      onRefreshPorts,
      onSelectPort,
      onChangeBaudRate,
      onConnect,
      onDisconnect,
      onSendRawCommand,
      onInjectSimError,
      onInjectSimDisconnect,
      onExportLogsCsv,
    } = this.props;

    return (
      <div>
        <div className="gpp-section">
          <div className="gpp-section-title">Serial & Simulator Connection</div>
          <div className="gpp-field">
            <label>Port</label>
            <div style={{ display: 'flex', gap: '6px' }}>
              <select className="gpp-select" value={selectedPort} onChange={(e) => onSelectPort(e.target.value)} disabled={isConnected}>
                {ports.map((p) => (
                  <option key={p.port} value={p.port}>
                    {p.port} {p.manufacturer ? `— ${p.manufacturer}` : ''}
                  </option>
                ))}
              </select>
              <button type="button" className="gpp-btn" onClick={onRefreshPorts} disabled={isConnected}>↻</button>
            </div>
          </div>
          <div className="gpp-field">
            <label>Baud Rate</label>
            <select className="gpp-select" value={baudRate} onChange={(e) => onChangeBaudRate(Number(e.target.value))} disabled={isConnected}>
              <option value={115200}>115200 (GRBL 1.1 Default)</option>
              <option value={9600}>9600</option>
              <option value={57600}>57600</option>
              <option value={250000}>250000</option>
            </select>
          </div>
          <div style={{ display: 'flex', gap: '6px' }}>
            {!isConnected ? (
              <button type="button" className="gpp-btn gpp-btn-primary" style={{ flex: 1 }} onClick={onConnect}>Connect</button>
            ) : (
              <button type="button" className="gpp-btn gpp-btn-danger" style={{ flex: 1 }} onClick={onDisconnect}>Disconnect</button>
            )}
          </div>
        </div>

        <div className="gpp-section">
          <div className="gpp-section-title">Controller Diagnostics</div>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            <button type="button" className="gpp-btn" disabled={!isConnected} onClick={() => onSendRawCommand('$$')}>$$ Settings</button>
            <button type="button" className="gpp-btn" disabled={!isConnected} onClick={() => onSendRawCommand('$I')}>$I Info</button>
            <button type="button" className="gpp-btn" disabled={!isConnected} onClick={() => onSendRawCommand('$G')}>$G Parser</button>
          </div>
          {isConnected && isSimulated && (
            <div style={{ display: 'flex', gap: '6px', marginTop: '4px' }}>
              <button type="button" className="gpp-btn gpp-btn-warn" style={{ flex: 1 }} onClick={onInjectSimError}>Sim error:20</button>
              <button type="button" className="gpp-btn gpp-btn-danger" style={{ flex: 1 }} onClick={onInjectSimDisconnect}>Sim Disconnect</button>
            </div>
          )}
        </div>

        <div className="gpp-section">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div className="gpp-section-title">Serial Communication Log</div>
            <button type="button" className="gpp-btn" style={{ height: '22px', fontSize: '10.5px' }} onClick={onExportLogsCsv}>Export CSV</button>
          </div>
          <div className="gpp-mono-box" style={{ maxHeight: '240px' }}>
            {serialLogs.length === 0 ? 'No serial traffic yet.' : serialLogs.slice(-80).map((l, idx) => `${l.direction === 'TX' ? '>' : '<'} ${l.message}`).join('\n')}
          </div>
        </div>
      </div>
    );
  }

  render() {
    const { activeTab } = this.state;
    return (
      <aside className="gpp-inspector">
        <div className="gpp-tabs">
          <button type="button" className={`gpp-tab ${activeTab === 'properties' ? 'active' : ''}`} onClick={() => this.setState({ activeTab: 'properties' })}>Properties</button>
          <button type="button" className={`gpp-tab ${activeTab === 'gcode' ? 'active' : ''}`} onClick={() => this.setState({ activeTab: 'gcode' })}>Plot & G-code</button>
          <button type="button" className={`gpp-tab ${activeTab === 'control' ? 'active' : ''}`} onClick={() => this.setState({ activeTab: 'control' })}>Control</button>
          <button type="button" className={`gpp-tab ${activeTab === 'device' ? 'active' : ''}`} onClick={() => this.setState({ activeTab: 'device' })}>Device</button>
        </div>
        <div className="gpp-inspector-body">
          {activeTab === 'properties' && this.renderPropertiesTab()}
          {activeTab === 'gcode' && this.renderGCodeTab()}
          {activeTab === 'control' && this.renderControlTab()}
          {activeTab === 'device' && this.renderDeviceTab()}
        </div>
      </aside>
    );
  }
}
