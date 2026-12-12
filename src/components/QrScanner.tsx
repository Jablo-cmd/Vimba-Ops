import {useEffect,useRef,useState} from "react";

interface Detector{detect(src:HTMLVideoElement):Promise<{rawValue:string}[]>}
type DetectorCtor=new(o:{formats:string[]})=>Detector;
const ctor=():DetectorCtor|null=>(typeof window!=="undefined"&&"BarcodeDetector" in window?(window as unknown as {BarcodeDetector:DetectorCtor}).BarcodeDetector:null);
export const qrCameraSupported=()=>ctor()!==null&&typeof navigator!=="undefined"&&!!navigator.mediaDevices?.getUserMedia;

/** Camera QR scanning via the browser's BarcodeDetector. Where unsupported the caller keeps the typed-code fallback. */
export default function QrScanner({onCode,onClose}:{onCode:(v:string)=>void;onClose:()=>void}){
  const video=useRef<HTMLVideoElement>(null);const[err,setErr]=useState("");
  useEffect(()=>{
    let stop=false;let stream:MediaStream|null=null;let timer=0;
    const C=ctor();if(!C){setErr("This browser cannot scan QR codes. Type the code instead.");return}
    const det=new C({formats:["qr_code"]});
    navigator.mediaDevices.getUserMedia({video:{facingMode:"environment"}}).then(s=>{
      if(stop){s.getTracks().forEach(t=>t.stop());return}
      stream=s;const v=video.current;if(!v)return;v.srcObject=s;void v.play();
      const tick=()=>{if(stop)return;det.detect(v).then(r=>{const hit=r[0]?.rawValue;if(hit){stop=true;onCode(hit)}else timer=window.setTimeout(tick,250)}).catch(()=>{timer=window.setTimeout(tick,500)})};tick();
    }).catch(()=>setErr("Camera access was denied or is unavailable. Type the code instead."));
    return()=>{stop=true;window.clearTimeout(timer);stream?.getTracks().forEach(t=>t.stop())};
  },[onCode]);
  return <div className="mt-2 rounded-xl bg-slate-900 p-2">{err?<p role="alert" className="p-3 text-sm text-red-200">{err}</p>:<video ref={video} muted playsInline className="max-h-64 w-full rounded-lg" aria-label="Camera preview"/>}<button type="button" className="mt-2 text-xs font-semibold text-white underline" onClick={onClose}>Close camera</button></div>;
}
