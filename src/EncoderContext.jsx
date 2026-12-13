import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react'

const DEVICE_NAME = 'ESP32_ENCODER'
const PRIMARY_SERVICE_UUID = '6e400001-b5a3-f393-e0a9-e50e24dcca9e'
const RECEIVE_CHARACTERISTIC_UUID = '6e400003-b5a3-f393-e0a9-e50e24dcca9e'
const SEND_CHARACTERISTIC_UUID = '6e400002-b5a3-f393-e0a9-e50e24dcca9e'
const CALIBRATION_STORAGE_KEY = 'encoderCalibrationGain'
const WHEEL_DIAMETER_STORAGE_KEY = 'encoderWheelDiameter'
const WEIGHT_STORAGE_KEY = 'encoderWeight'

const EncoderContext = createContext(null)

function fitGain(trueMm, measuredMm, countMm) {
  const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length
  const meanTrue = mean(trueMm)
  const meanMeasured = mean(measuredMm)
  let sumSquaredTrue = 0
  let sumProduct = 0

  for (let index = 0; index < trueMm.length; index += 1) {
    sumSquaredTrue += (trueMm[index] - meanTrue) ** 2
    sumProduct += (trueMm[index] - meanTrue) * (measuredMm[index] - meanMeasured)
  }

  const slope = sumProduct / sumSquaredTrue
  if (!Number.isFinite(slope) || slope === 0) {
    throw new Error('Calibration measurements are invalid. Please repeat calibration.')
  }

  const offset = meanMeasured - slope * meanTrue
  const residuals = measuredMm.map(
    (measured, index) => measured - (slope * trueMm[index] + offset),
  )
  const maxResidual = Math.max(...residuals.map(Math.abs))

  return {
    gain: 1 / slope,
    gainOnlyOk: Math.abs(offset) <= countMm && maxResidual <= countMm,
  }
}

async function startNotifications(characteristic) {
  try {
    await characteristic.startNotifications()
  } catch (error) {
    if (!(error instanceof Error) || error.name !== 'NotSupportedError') {
      throw error
    }
    await new Promise((resolve) => setTimeout(resolve, 100))
    await startNotifications(characteristic)
  }
}

export function EncoderProvider({ children }) {
  const [deviceName, setDeviceName] = useState('')
  const [isConnected, setIsConnected] = useState(false)
  const [isConnecting, setIsConnecting] = useState(false)
  const [distance, setDistance] = useState(0)
  const [reps, setReps] = useState([])
  const [viewing, setViewing] = useState('con')
  const [direction, setDirectionState] = useState('up')
  const [mode, setModeState] = useState('reps')
  const [wheelDiameter, setWheelDiameter] = useState(
    () => localStorage.getItem(WHEEL_DIAMETER_STORAGE_KEY) || '50',
  )
  const [calibrationGain, setCalibrationGain] = useState(
    () => localStorage.getItem(CALIBRATION_STORAGE_KEY) || '1.0',
  )
  const [weight, setWeight] = useState(
    () => localStorage.getItem(WEIGHT_STORAGE_KEY) || '20',
  )
  const [popups, setPopups] = useState([])
  const deviceRef = useRef(null)
  const sendCharacteristicRef = useRef(null)
  const modeRef = useRef('reps')
  const currentRepIndexRef = useRef(0)

  const addPopup = useCallback((message, variant = 'success') => {
    setPopups(p => [...p,{ message, variant, id: Date.now() }])
  }, []);

  const clearPopups = useCallback(() => setPopups([]), []);
  const removePopup = useCallback((popup) => setPopups(ps => ps.filter((p) => p.message !== popup.message)), [])

  const reportError = useCallback((message) => addPopup(message, 'danger'), [addPopup])

  const setMode = useCallback((newMode) => {
    modeRef.current = newMode
    setModeState(newMode)
  }, [])

  const sendBluetooth = useCallback(async (text) => {
    const characteristic = sendCharacteristicRef.current
    if (!characteristic) return
    await characteristic.writeValueWithResponse(new TextEncoder().encode(text))
  }, [])

  const handleCharacteristicChange = useCallback((event) => {
    try {
      const value = new TextDecoder().decode(event.target.value)
      if (value.startsWith('con-')) {
        if (modeRef.current !== 'reps') return;
        console.log(value);
        const { rom, vmax, mean_v: vmean, vmp, ttpv_ms, peak_a } = JSON.parse(value.slice(4));

        const con = {
          rom, vmax, vmp, vmean, ttpv_ms, peak_a,
          acc_index: (vmax / ttpv_ms * 1000) || 0,
          weight,
          mean_force: weight * 9.81,
          peak_force: weight * peak_a,
          mean_power: weight * 9.81 * vmp,
          peak_power: weight * peak_a * vmax
        }

        setReps((current) => [
          ...current,
          { con, ecc: { rom: '--', vmax: '--', vmean: '--', ttpv_ms: '--', peak_a: '--' } },
        ])
      } else if (value.startsWith('ecc-')) {
        if (modeRef.current !== 'reps') return
        const { rom, mean_v: vmean, vmax, ttpv_ms, peak_a } = JSON.parse(value.slice(4));

        const ecc ={
          rom, vmean, vmax, ttpv_ms, peak_a,
          acc_index: (vmax / ttpv_ms * 1000) || 0,
          weight,
          mean_force: weight * 9.81,
          peak_force: weight * peak_a,
          mean_power: weight * 9.81 * vmean,
          peak_power: weight * peak_a * vmax
        }

        const repIndex = currentRepIndexRef.current
        setReps((current) => {
          if (repIndex >= current.length) return current
          const updated = [...current]
          updated[repIndex] = { ...updated[repIndex], ecc }
          return updated
        })
        currentRepIndexRef.current += 1
      } else if (value.startsWith('msg-')) {
        addPopup(value.slice(4))
      } else if (value.startsWith('d-')) {
        const nextDistance = Number.parseFloat(value.slice(2))
        if (Number.isFinite(nextDistance)) setDistance(nextDistance)
      }
    } catch (error) {
      console.error('Unable to process encoder notification:', error)
      addPopup('Received an invalid message from the encoder.', 'danger')
    }
  }, [addPopup])

  const handleDisconnected = useCallback(() => {
    deviceRef.current = null
    sendCharacteristicRef.current = null
    setDeviceName('')
    setIsConnected(false)
  }, [])

  const connect = useCallback(async () => {
    if (!navigator.bluetooth) {
      addPopup('Web Bluetooth is not available in this browser.', 'danger')
      return
    }

    setIsConnecting(true)
    let connectingDevice
    try {
      connectingDevice = await navigator.bluetooth.requestDevice({
        filters: [{ name: DEVICE_NAME }],
        optionalServices: [PRIMARY_SERVICE_UUID],
      })
      const server = await connectingDevice.gatt.connect()
      const service = await server.getPrimaryService(PRIMARY_SERVICE_UUID)
      const receiveCharacteristic = await service.getCharacteristic(RECEIVE_CHARACTERISTIC_UUID)
      const sendCharacteristic = await service.getCharacteristic(SEND_CHARACTERISTIC_UUID)

      receiveCharacteristic.addEventListener('characteristicvaluechanged', handleCharacteristicChange)
      await startNotifications(receiveCharacteristic)

      connectingDevice.addEventListener('gattserverdisconnected', handleDisconnected)
      deviceRef.current = connectingDevice
      sendCharacteristicRef.current = sendCharacteristic
      setDeviceName(connectingDevice.name || DEVICE_NAME)
      setIsConnected(true)

      const savedDiameter = localStorage.getItem(WHEEL_DIAMETER_STORAGE_KEY) || wheelDiameter
      await sendBluetooth(`cmd-dia${savedDiameter}`)
      await sendBluetooth('cmd-distance-on')

      const savedGain = localStorage.getItem(CALIBRATION_STORAGE_KEY);
      if (savedGain)
      {
        setCalibrationGain(parseFloat(savedGain));
        await sendBluetooth(`cmd-cal${savedGain}`);
      }
    } catch (error) {
      console.error('Unable to connect to encoder:', error)
      addPopup(error instanceof Error ? error.message : 'Unable to connect to encoder.', 'danger')
      const device = connectingDevice || deviceRef.current
      if (device?.gatt?.connected) device.gatt.disconnect()
      deviceRef.current = null
      sendCharacteristicRef.current = null
      setIsConnected(false)
    } finally {
      setIsConnecting(false)
    }
  }, [handleCharacteristicChange, handleDisconnected, sendBluetooth, addPopup, wheelDiameter])

  const disconnect = useCallback(async () => {
    const device = deviceRef.current
    if (device?.gatt?.connected) device.gatt.disconnect()
    handleDisconnected()
  }, [handleDisconnected])

  const setDirection = useCallback(async (newDirection) => {
    await sendBluetooth(newDirection === 'up' ? 'cmd-up' : 'cmd-down')
    setDirectionState(newDirection)
  }, [sendBluetooth])

  const resetEncoder = useCallback(() => sendBluetooth('cmd-reset'), [sendBluetooth])

  const resetReps = useCallback(async () => {
    setReps([])
    currentRepIndexRef.current = 0
    setViewing('con')
    await resetEncoder()
  }, [resetEncoder])

  const saveWheelDiameter = useCallback(async (value) => {
    const diameter = Number(value)
    if (!Number.isFinite(diameter) || diameter <= 0) {
      throw new Error('Wheel diameter must be a number greater than zero.')
    }
    const normalizedDiameter = String(value)
    await sendBluetooth(`cmd-dia${normalizedDiameter}`)
    localStorage.setItem(WHEEL_DIAMETER_STORAGE_KEY, normalizedDiameter)
    setWheelDiameter(normalizedDiameter)
    addPopup('Wheel diameter saved.')
  }, [sendBluetooth, addPopup])

  const saveWeight = useCallback((value) => {
    const weight = Number(value)
    if (!Number.isFinite(weight) || weight <= 0) {
      throw new Error('Weight must be a number greater than zero.')
    }
    const normalizedWeight = String(value)
    localStorage.setItem(WEIGHT_STORAGE_KEY, normalizedWeight)
    setWeight(normalizedWeight)
    addPopup('Weight saved.')
  }, [sendBluetooth, addPopup])

  const calibrate = useCallback(async (markers, measurements) => {
    const calibration = fitGain(markers, measurements, 3.77)
    if (!Number.isFinite(calibration.gain)) {
      throw new Error('Calibration did not produce a valid gain. Please repeat calibration.')
    }
    await sendBluetooth(`cmd-cal${calibration.gain.toFixed(3)}`)
    localStorage.setItem(CALIBRATION_STORAGE_KEY, String(calibration.gain));
    setCalibrationGain(calibration.gain);
    addPopup(
      calibration.gainOnlyOk
        ? 'Calibration complete.'
        : 'Calibration saved. Measurement residuals are higher than expected.',
      calibration.gainOnlyOk ? 'success' : 'warning',
    )
  }, [sendBluetooth, addPopup])

  const value = useMemo(() => ({
    deviceName,
    isConnected,
    isConnecting,
    popups,
    clearPopups,
    removePopup,
    reportError,
    distance,
    reps,
    viewing,
    setViewing,
    direction,
    setDirection,
    mode,
    setMode,
    wheelDiameter,
    saveWheelDiameter,
    weight,
    saveWeight,
    connect,
    disconnect,
    sendBluetooth,
    resetEncoder,
    resetReps,
    calibrate,
    calibrationGain
  }), [
    calibrate,
    calibrationGain,
    clearPopups,
    removePopup,
    connect,
    deviceName,
    direction,
    disconnect,
    distance,
    isConnected,
    isConnecting,
    mode,
    popups,
    reps,
    reportError,
    resetEncoder,
    resetReps,
    saveWheelDiameter,
    weight,
    saveWeight,
    sendBluetooth,
    setDirection,
    setMode,
    viewing,
    wheelDiameter,
  ])

  return <EncoderContext.Provider value={value}>{children}</EncoderContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useEncoder() {
  const context = useContext(EncoderContext)
  if (!context) throw new Error('useEncoder must be used within an EncoderProvider')
  return context
}
