import { useState } from 'react'
import { Alert, Button, Col, Form, Modal, Navbar, Offcanvas, Row, Table } from 'react-bootstrap'
import { EncoderProvider, useEncoder } from './EncoderContext.jsx'
import Popup from "./Components/Popup.jsx";
import { HiDotsHorizontal } from "react-icons/hi";
import { IoMdSettings } from "react-icons/io";
import { FaWeightHanging } from "react-icons/fa6";
import { LuDiameter } from "react-icons/lu";
import './App.css'
function EncoderApp() {
  const {
    connect,
    disconnect,
    isConnected,
    isConnecting,
    popups,
    addPopup,
    removePopup,
    reportError,
    distance,
    reps,
    viewing,
    setViewing,
    direction,
    setDirection,
    resetReps,
    wheelDiameter,
    saveWheelDiameter,
    weight,
    saveWeight,
    setMode,
    sendBluetooth,
    resetEncoder,
    calibrate,
    calibrationGain
  } = useEncoder()
  const [showSettings, setShowSettings] = useState(false)
  const [showCalibration, setShowCalibration] = useState(false)
  const [repInfo, setRepInfo] = useState(null);
  const [repInfoModal, setRepInfoModal] = useState(false);

  const [calibrationIndex, setCalibrationIndex] = useState(0)
  const [calibrationValues, setCalibrationValues] = useState([])
  const [diameterInput, setDiameterInput] = useState(wheelDiameter)
  const [weightInput, setWeightInput] = useState(weight)
  const calibrationMarkers = [0, 100, 200, 300, 400, 500, 600, 700, 800, 900, 1000, 0]

  const runAction = async (action) => {
    try {
      await action()
    } catch (error) {
      console.error(error)
      reportError(error instanceof Error ? error.message : 'The requested action failed.')
    }
  }

  const openCalibration = async () => {
    setShowSettings(false)
    setCalibrationIndex(0)
    setCalibrationValues([])
    setShowCalibration(true)
    setMode('calib')
    await sendBluetooth('cmd-cal1.0')
  }

  const nextCalibrationStep = async () => {
    const nextValues = [...calibrationValues, distance]
    setCalibrationValues(nextValues)

    if (calibrationIndex === calibrationMarkers.length - 1) {
      await calibrate(calibrationMarkers, nextValues)
      setShowCalibration(false)
      setMode('reps')
      return
    }

    setCalibrationIndex((index) => index + 1)
  }

  const closeCalibration = () => {
    setShowCalibration(false)
    setMode('reps')
  }

  const submitWheelDiameter = async (event) => {
    event.preventDefault()
    await saveWheelDiameter(diameterInput)
    setShowSettings(false)
  }

  const submitWeight = async (event) => {
    event.preventDefault()
    await saveWeight(weightInput)
    setShowSettings(false)
  }

  const isConcentric = viewing === 'con'

  return (
    <div className="app-shell">
      <Navbar variant="dark" className="app-navbar px-3 px-md-4 d-flex justify-content-between">
        <Navbar.Brand>ESP32 Encoder</Navbar.Brand>
        <div className="d-flex align-items-center gap-2">
          {isConnected ? (
            <>
              <span className="connection-label">Connected ✅</span>
              <Button variant="danger" size="sm" onClick={() => runAction(disconnect)}>
                Disconnect
              </Button>
            </>
          ) : (
            <Button
              variant="primary"
              onClick={() => runAction(connect)}
              disabled={isConnecting}
            >
              {isConnecting ? 'Connecting…' : 'Connect Encoder'}
            </Button>
          )}
        </div>
      </Navbar>

      <div id="popup-container">
      {
        popups.map((popup)=>
        
        <Popup key={`popup-${popup.message}`} popup={popup} removePopup={removePopup} />
        )
      }
      </div>

      <main>
        <div className="d-flex gap-2 m-3">
          <Button
            variant="primary"
            className="settings-button"
            aria-label="Open settings"
            onClick={() => {
              setDiameterInput(wheelDiameter)
              setShowSettings(true)
            }}
          >
            <IoMdSettings size={50}/>
          </Button>
          <div className="distance-display">
            D:&nbsp;<span>{distance}</span>&nbsp;mm
          </div>
        </div>

        <div className="container reps-container">
          <div className="d-flex justify-content-center align-items-center gap-3 p-2 my-3">
            <Button
              variant="outline-light"
              className={`direction-button ${direction === 'up' ? 'active' : ''}`}
              onClick={() => runAction(() => setDirection('up'))}
            >
              Up
            </Button>
            <Button
              variant="outline-light"
              className={`direction-button ${direction === 'down' ? 'active' : ''}`}
              onClick={() => runAction(() => setDirection('down'))}
            >
              Down
            </Button>
          </div>

          <div className="d-flex justify-content-between align-items-end">
            <div className="d-flex gap-2">
              <Button
                variant="link"
                className={`phase-button ${isConcentric ? 'selected' : ''}`}
                onClick={() => setViewing('con')}
              >
                Concentric
                <img src="/img/concentric.png" height="40" alt="" />
              </Button>
              <Button
                variant="link"
                className={`phase-button ${!isConcentric ? 'selected' : ''}`}
                onClick={() => setViewing('ecc')}
              >
                Eccentric
                <img src="/img/eccentric.png" height="40" alt="" />
              </Button>
            </div>
            <Button variant="danger" className="mb-2" onClick={() => runAction(resetReps)}>
              Reset
            </Button>
          </div>

          <Table responsive className="rep-table mb-5">
            <thead>
              <tr>
                <th>Count</th>
                <th>ROM (mm)</th>
                <th>{isConcentric ? 'VMP' : 'Vmean'} (m/s)</th>
                <th>Vmax (m/s)</th>
                <th></th>
              </tr>
            </thead>
            <tbody className="text-black">
              {reps.length === 0 ? (
                <tr>
                  <td colSpan={4} className="empty-reps">
                    No Reps recorded yet
                  </td>
                </tr>
              ) : (
                reps.map((rep, index) => {
                  const values = isConcentric ? rep.con : rep.ecc
                  return (
                    <tr className={index === reps.length - 1 ? 'latest-rep' : ''} key={index}>
                      <td>{index + 1}</td>
                      <td>{values.rom}</td>
                      <td>{isConcentric ? values.vmp : values.vmean}</td>
                      <td>{values.vmax}</td>
                      <td>
                        <Button className="rounded-pill border-0 d-flex justify-content-center align-items-center p-0" style={{backgroundColor:"var(--encoder-green)",width:"30px",height:"30px"}} onClick={()=>{setRepInfo(rep);setRepInfoModal(true);}}><HiDotsHorizontal size={20} /></Button>
                        </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </Table>
        </div>
      </main>

      <Offcanvas show={showSettings} onHide={() => setShowSettings(false)}>
        <Offcanvas.Header closeButton>
          <Offcanvas.Title>Settings</Offcanvas.Title>
        </Offcanvas.Header>
        <Offcanvas.Body>
          <Form onSubmit={(event) => runAction(() => submitWheelDiameter(event))}>
            <Form.Group className="mb-3" controlId="wheel-diameter-input">
              <Form.Label><LuDiameter size={20} className="mb-1" /> Wheel Diameter (mm)</Form.Label>
              <div className="d-flex gap-3">
                <Form.Control
                  type="number"
                  min="0"
                  step="any"
                  placeholder="Enter value"
                  value={diameterInput}
                  onChange={(event) => setDiameterInput(event.target.value)}
                  required
                />
                <Button type="submit">Save</Button>
              </div>
            </Form.Group>
          </Form>
          <hr />
          
          <div>
            <p>Calibration Gain: <b>{(Number(calibrationGain) || 1).toFixed(3)}</b></p>
            <Button onClick={() => runAction(openCalibration)}>Calibrate Distance</Button>
          </div>

          <hr />

          <Form onSubmit={(event) => runAction(() => submitWeight(event))}>
            <Form.Group className="mb-3" controlId="weight-input">
              <Form.Label><FaWeightHanging size={20} className="mb-1"/> Weight (kg)</Form.Label>
              <div className="d-flex gap-3">
                <Form.Control
                  type="number"
                  min="0"
                  step="any"
                  placeholder="Enter value"
                  value={weightInput}
                  onChange={(event) => setWeightInput(event.target.value)}
                  required
                />
                <Button type="submit">Save</Button>
              </div>
            </Form.Group>
          </Form>
            

        </Offcanvas.Body>
      </Offcanvas>

      

      <Modal
        show={showCalibration}
        onHide={closeCalibration}
        backdrop="static"
        keyboard={false}
        centered
      >
        <Modal.Header>
          <Modal.Title>Calibration</Modal.Title>
        </Modal.Header>
        <Modal.Body className="calibration-body">
          <span>Calibrate to</span>
          <h1>{calibrationMarkers[calibrationIndex]}mm</h1>
          <div className="fs-5">
            Encoder Distance: {distance} mm
          </div>
          <Button onClick={() => runAction(nextCalibrationStep)}>
            {calibrationIndex === calibrationMarkers.length - 1 ? 'Finish Calibration' : 'Next'}
          </Button>
        </Modal.Body>
        <Modal.Footer>
          <Button variant="secondary" onClick={() => runAction(resetEncoder)}>
            Reset Encoder
          </Button>
          <Button variant="secondary" onClick={closeCalibration}>
            Cancel Calibration
          </Button>
        </Modal.Footer>
      </Modal>


      <RepInfoModal show={repInfoModal} repInfo={repInfo} hide={()=>setRepInfoModal(false)} exit={()=>setRepInfo(null)} />
    </div>
  )
}


function RepInfoModal({show, repInfo, hide, exit})
{
  return (
    <Modal
      show={show}
      onHide={hide}
      onExited={exit}
      centered
    >
      <Modal.Header closeButton>
        <Modal.Title>Rep Information</Modal.Title>
      </Modal.Header>
      <Modal.Body className='p-0'>
      {
        repInfo &&
        <>
          <div className="w-100 text-white text-center p-2" style={{backgroundColor:"var(--encoder-green)"}}>Contentric Phase</div>
          <div className="p-2">
            <Row className="gy-2">
              <Col xs="6">ROM: <b>{repInfo.con.rom}</b>mm</Col>
              <Col xs="6">VMP: <b>{repInfo.con.vmp}</b>m/s</Col>
              <Col xs="6">Mean Velocity: <b>{repInfo.con.vmean}</b>m/s</Col>
              <Col xs="6">Peak Velocity (VMax): <b>{repInfo.con.vmax}</b>m/s</Col>
              <Col xs="6">Time to Peak Velocity: <b>{repInfo.con.ttpv_ms}</b>s</Col>
              <Col xs="6">Peak Acceleration: <b>{repInfo.con.peak_a}</b>m/s²</Col>
              <Col xs="6">Acceleration Index: <b>{repInfo.con.acc_index.toFixed(2)}</b></Col>

              <Col xs="12">Weight: <b>{repInfo.con.weight}</b>kg</Col>
              <Col xs="6">Mean Force: <b>{repInfo.con.mean_force.toFixed(2)}</b>N</Col>
              <Col xs="6">Peak Force: <b>{repInfo.con.peak_force.toFixed(2)}</b>N</Col>
              <Col xs="6">Mean Power (MPV): <b>{repInfo.con.mean_power.toFixed(2)}</b>W</Col>
              <Col xs="6">Peak Power: <b>{repInfo.con.peak_power.toFixed(2)}</b>W</Col>

            </Row>
          </div>
          <div className="w-100 text-white text-center p-2" style={{backgroundColor:"var(--encoder-green)"}}>Eccentric Phase</div>
          <div className="p-2">
          {
            repInfo?.ecc ?
            <Row className="gy-2">
              <Col xs="6">ROM: <b>{repInfo.ecc.rom}</b>mm</Col>
              <Col xs="6">Mean Velocity: <b>{repInfo.ecc.vmean}</b>m/s</Col>
              <Col xs="6">Peak Velocity (VMax): <b>{repInfo.ecc.vmax}</b>m/s</Col>
              <Col xs="6">Time to Peak Velocity: <b>{repInfo.ecc.ttpv_ms}</b>s</Col>
              <Col xs="6">Peak Acceleration: <b>{repInfo.ecc.peak_a}</b>m/s²</Col>
              <Col xs="6">Acceleration Index: <b>{repInfo.ecc.acc_index.toFixed(2)}</b></Col>

              <Col xs="12">Weight: <b>{repInfo.ecc.weight}</b>kg</Col>
              <Col xs="6">Mean Force: <b>{repInfo.ecc.mean_force.toFixed(2)}</b>N</Col>
              <Col xs="6">Peak Force: <b>{repInfo.ecc.peak_force.toFixed(2)}</b>N</Col>
              <Col xs="6">Mean Power (MV): <b>{repInfo.ecc.mean_power.toFixed(2)}</b>W</Col>
              <Col xs="6">Peak Power: <b>{repInfo.ecc.peak_power.toFixed(2)}</b>W</Col>
            </Row>
            :
            <p>Eccentric Phase not recorded</p>
          }
          </div>
        </>
      }
      </Modal.Body>
    </Modal>
  )
}

function App() {
  return (
    <EncoderProvider>
      <EncoderApp />
    </EncoderProvider>
  )
}

export default App
