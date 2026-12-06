import {sendBluetooth, getLastReadDistance, setMode} from "./main.js";

const calibStepContainer = document.getElementById('calibration-step');
const calibModalButton = document.getElementById('calibration-modal-button'); 
const calibNextButton = document.getElementById('calibration-next-button'); 
const calibCloseButton = document.getElementById('calibration-close-button'); 

const calibMarkers = [0,100,200,300,400,500,600,700,800,900,1000];
const calibValues = [0,0,0,0,0,0,0,0,0,0,0];
let currentCalibIndex = 0;

// trueMm: reference distances; measMm: raw ESP readings taken with the ESP gain = 1; same length
// countMm: distance of one encoder count (3.77 now, about 0.13 with the 600-pulse encoder)
function fitGain(trueMm, measMm, countMm) {
  const n = trueMm.length;
  const mean = a => a.reduce((s, v) => s + v, 0) / a.length;
  const mx = mean(trueMm), my = mean(measMm);

  let sxx = 0, sxy = 0;
  for (let i = 0; i < n; i++) {
    sxx += (trueMm[i] - mx) ** 2;
    sxy += (trueMm[i] - mx) * (measMm[i] - my);
  }
  const k = sxy / sxx;                 // measured = k * true + b
  const b = my - k * mx;               // intercept, for diagnosis only

  const residuals = measMm.map((m, i) => m - (k * trueMm[i] + b));
  const maxResidual = Math.max(...residuals.map(Math.abs));

  // relative uncertainty of the gain; only meaningful with 4+ points
  let relUncertainty = null;
  if (n > 3) {
    const s2 = residuals.reduce((s, r) => s + r * r, 0) / (n - 2);
    relUncertainty = Math.sqrt(s2 / sxx) / k;
  }

  return {
    gain: 1 / k,
    offsetMm: b,
    maxResidualMm: maxResidual,
    relUncertainty,
    gainOnlyOk: Math.abs(b) <= countMm && maxResidual <= countMm,
  };
}

async function loadCalib()
{
    const calibGain = localStorage.getItem("encoderCalibrationGain");
    if(calibGain)
    {
        await sendCalib(calibGain);
    }
}

async function sendCalib(calibGain)
{
    await sendBluetooth(`cmd-cal${calibGain}`);
    localStorage.setItem("encoderCalibrationGain", calibGain);
}

calibModalButton.addEventListener("click",async ()=>{
    
    document.getElementById("settings-offcanvas-button").click();

    currentCalibIndex = 0;
    calibStepContainer.querySelector('h1').textContent = `${calibMarkers[currentCalibIndex]}mm`;
    calibStepContainer.querySelector('button').textContent = "Next";
    setMode("calib");
    await sendBluetooth("cmd-cal1.0");
});

calibNextButton.addEventListener("click",async ()=>{
    
    calibValues[currentCalibIndex] = getLastReadDistance();
    currentCalibIndex++;
    calibStepContainer.querySelector('h1').textContent = `${calibMarkers[currentCalibIndex]}mm`;

    if(currentCalibIndex === calibMarkers.length-1)
    {
        calibStepContainer.querySelector('button').textContent = "Finish Calibration";
    }

    if(currentCalibIndex === calibMarkers.length)
    {
        const cal = fitGain(calibMarkers, calibValues, 3.77);
        console.log("Calibration result:", cal);

        await sendCalib(cal.gain);
        calibCloseButton.click();
        setMode("reps");
    }

});

(async()=>loadCalib())();


