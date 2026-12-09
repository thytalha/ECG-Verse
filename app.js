/* ============ STATE ============ */
var cur=byId.nsr, lead='II', playing=true, speed=1, paper=25, compare=false, calA=.24, calB=.35;
var simT=0, lastTs=null;
var QTC_MODE='bazett';
function qtcCalc(qtMs,rrMs){ if(!(qtMs>0)||!(rrMs>0))return null; var rrS=rrMs/1000; return Math.round(QTC_MODE==='fridericia' ? qtMs/Math.cbrt(rrS) : qtMs/Math.sqrt(rrS)); }
function qtcName(){ return QTC_MODE==='fridericia'?'Fridericia':'Bazett'; }

/* ============ WAVEFORM ENGINE ============ */
function g(x,mu,sig,amp){var d=(x-mu)/sig;return amp*Math.exp(-d*d)}
/* ============ SHARED VECTOR MODEL ============
   All 12 leads are projections of ONE electrical event. Limb leads project the
   frontal-plane P / QRS / T vectors onto each lead's fixed angle, so Einthoven's
   law (II = I + III) and the augmented-lead relationships hold automatically,
   and the axis parameter genuinely rotates the QRS (and T) vectors — LAFB and
   LPFB are simply axis values, and they draw correctly in every limb lead.
   Precordial leads use position templates: R grows and S shrinks V1→V6 (normal
   R-wave progression), a small septal q appears in V5–V6, and the LVH lv
   parameter raises precordial/lateral voltages and adds lateral strain. */
var LEAD_ANGLE={I:0,II:60,III:120,aVR:-150,aVL:-30,aVF:90};
var REV_ANGLE={I:180,II:120,III:60,aVR:-30,aVL:-150,aVF:90}; /* arm-electrode reversal & dextrocardia mirror the limb leads: I inverts, II<->III, aVR<->aVL */
var PREC_R=[0.25,0.42,0.58,0.78,0.92,1.0], PREC_S=[1.0,0.85,0.6,0.34,0.17,0.08];
function leadProj(r,ld){
  var axis=(r.P.axis!=null?r.P.axis:60);
  if(LEAD_ANGLE[ld]!=null){
    var ang=((r.P.rev||r.P.dextro)?REV_ANGLE[ld]:LEAD_ANGLE[ld])*Math.PI/180;
    function proj(va){return Math.cos(ang-va*Math.PI/180)}
    var sc=(ld==='aVR')?0.7:((ld==='aVL'||ld==='aVF')?0.9:1);
    return {limb:true,p:proj(55)*sc,qrs:proj(axis)*sc,t:proj(axis-15)*sc,rf:1,sf:0.3,idx:-1};
  }
  var idx=LEADKEYS.indexOf(ld)-6, rf=PREC_R[idx], sf=PREC_S[idx];
  if(r.P.dextro){rf=PREC_R[5-idx];sf=PREC_S[5-idx]} /* reverse R-wave progression */
  if(r.P.rv){ if(idx===0){rf=1.3;sf=0.12} else rf*=0.65 } /* dominant R in V1 */
  if(r.P.lv)rf*=1.3; /* LVH: genuinely taller precordial R waves */
  return {limb:false,p:0.3+0.35*rf,qrs:1,t:0.45+0.55*rf,rf:rf,sf:sf,idx:idx};
}
function leadMod(r,ld){
  var m={amp:1,st:r.P.st||0,tScale:1,tBoost:1,invert:1,prAmp:0};
  var terr=r.P.stTerr;
  if(terr){var map={ant:{V1:1.6,V2:2.6,V3:3,V4:2.6,V5:1,V6:.6,I:.8,aVL:1,II:-.8,III:-1,aVF:-.9,aVR:-.4},
    inf:{II:2.2,III:3,aVF:2.6,I:-1.2,aVL:-1.6,V1:.2,V2:-.4,V3:-.3,V4:.2,V5:.4,V6:.4,aVR:-.5},
    lat:{I:2.2,aVL:2.6,V5:2.4,V6:2.2,II:-.8,III:-1.2,aVF:-.8,V1:.2,V2:.3,V3:.6,V4:1.2,aVR:-.6},
    antlat:{V1:1.2,V2:2.2,V3:2.6,V4:2.6,V5:2.2,V6:1.8,I:1.8,aVL:2.2,II:-.8,III:-1,aVF:-.9,aVR:-.4},
    avr:{V1:2,V2:2.4,aVR:1.8,V3:1,V4:.6,V5:.4,V6:.3,I:-.8,aVL:-1,II:-1,III:-1.2,aVF:-1}};
    m.st=(map[terr][ld]!=null?map[terr][ld]:0);
    if(m.st>=1.5)m.tBoost=1.6; /* hyperacute T in the infarct territory */
    if(m.st<=-0.8)m.tBoost=0.8;}
  if(r.id==='pericard'||r.P.diffuseST){m.st=(ld==='aVR')?-0.8:((ld==='V1')?-0.4:(r.P.diffuseST?2.1:1.2)); m.prAmp=(ld==='aVR')?0.08:-0.07; m.concave=1} /* PR elevation in aVR, PR depression elsewhere, reciprocal ST depression aVR/V1 */
  if(r.id==='nstemi'){m.st=(ld==='aVR')?0.5:-1.4}
  if(r.P.dewinter){ if(['V2','V3','V4','V5','V6'].indexOf(ld)>=0){m.dewinter=1;m.st=-1.2;m.tBoost=2.0;m.tWide=1.15} else {m.st=-0.3} } /* upsloping J-point depression + tall broad symmetrical T, V2-V6 */
  if(r.P.brug){ if(ld==='V1'||ld==='V2'){m.cove=1;m.tScale=-1} else if(ld==='V3'){m.cove=0.55;m.tScale=-0.7} else m.st=0.1 } /* Type 1 Brugada: coved STE >=2 mm, downsloping, inverted T, V1-V2 (+/- V3) */
  if(r.P.sgarb&&(ld==='V5'||ld==='V6'||ld==='I'))m.st=1.6;
  if(r.P.sgarbCrit===1){ if(['I','aVL','V5','V6'].indexOf(ld)>=0)m.st=1.3 } /* concordant STE >=1 mm where QRS is positive */
  if(r.P.sgarbCrit===2){ if(['V1','V2','V3'].indexOf(ld)>=0)m.st=-1.3 } /* concordant ST depression >=1 mm where QRS (QS/rS) is negative */
  if(r.P.sgarbCrit===3){ if(['I','aVL','V5','V6'].indexOf(ld)>=0)m.st=5.2 } /* excessively discordant STE >=5 mm */
  if(r.P.rbbb){ if(ld==='V1')m.rsr=1; if(ld==='V6'||ld==='I')m.wideS=1; if(['V1','V2','V3'].indexOf(ld)>=0)m.tScale=-1; } /* rsR' V1, broad terminal S in I AND V6, secondary T inversion V1-V3 */
  if(r.P.lbbb){ if(ld==='V1'||ld==='V2'){m.qs=1;m.tScale=1.5} if(['I','aVL','V5','V6'].indexOf(ld)>=0){m.lbbbLat=1;m.tScale=-1} } /* QS/rS V1-V2 with upright discordant T; broad notched R, no septal q, inverted discordant T laterally */
  if(r.P.highV12&&(ld==='V1'||ld==='V2'))m.qs=1;
  if(r.P.lv){ if(['I','aVL','V5','V6'].indexOf(ld)>=0){m.st=-0.9;m.tScale=-1} if(ld==='V1')m.deepS=1.5 } /* LVH strain + deep S V1 + tall R V5-V6 */
  if(r.P.rv){ if(['V1','V2','V3'].indexOf(ld)>=0)m.tScale=-1.2; if(ld==='V5'||ld==='V6')m.deepS=2.1 } /* RV strain, deep S V5-V6, dominant R V1 */
  if(r.P.arvc&&(['V1','V2','V3'].indexOf(ld)>=0))m.tScale=-1.3; /* ARVC right-precordial T inversion (epsilon wave drawn in beatV) */
  if(r.P.s1q3&&ld==='III')m.tScale=-1.3;
  if(r.id==='peacute'||r.P.s1q3){ if(['V1','V2','V3','V4'].indexOf(ld)>=0)m.tScale=-1.2 } /* PE: right-heart strain T inversion V1-V4 */
  if(r.P.tako){ if(ld!=='aVR')m.tScale=-1.7 } /* Takotsubo: deep widespread T inversion + long QT */
  if(r.P.qwave){var qt2=r.P.qTerr, antL=['V1','V2','V3','V4'], latL=['I','aVL','V5','V6'], infL=['II','III','aVF'];
    if((qt2==='ant'&&antL.indexOf(ld)>=0)||(qt2==='antlat'&&(antL.concat(latL).indexOf(ld)>=0))){m.tScale=-1.5;m.st=Math.max(m.st,0.3)}
    if(qt2==='inf'&&infL.indexOf(ld)>=0){m.tScale=-1.4;m.st=0.2}}
  if(r.id==='wellens'&&(ld==='V2'||ld==='V3'))m.tScale=-2.4;
  if(r.P.wellensA&&(ld==='V2'||ld==='V3'))m.biphasicT=1;
  return m;
}
var FROZEN=false; /* true only while the frozen-beat diagram samples a beat */
/* voltage (mV) at phase tsec within one beat whose QRS sits at t=0 */
/* ================= WAVEFORM ENGINE =================
   Kept separate from the DIAGNOSIS DATABASE above: the database (RHYTHMS)
   only describes what each ECG must look like (flags, intervals, amplitudes);
   this engine independently renders that morphology.
   QRS TEMPLATES (each with its own onset / amplitude / duration / terminal
   shape — no single generic Gaussian QRS): normal, rS, QS, qR, RS, rSR',
   notched R, broad monophasic R, wide ventricular, paced.
   T-WAVE TEMPLATES: normal, hyperacute (tBoost), peaked tented (narrow tW,
   tall tAmp), deep symmetrical inversion (negative tScale, wide tW), biphasic
   (Wellens A), flat (small tAmp), discordant (tScale -1 in BBB/pacing),
   giant negative (cerebral T), broad (wide tW), prominent U (separate uAmp
   wave after the T — never merged into the QT). */
function flutterSaw(p){ /* sawtooth: steep downstroke, gradual upstroke — negative in II/III/aVF, sign-flipped positive in V1 */
  p=((p%1)+1)%1; return p<0.15 ? (0.04-0.20*(p/0.15)) : (-0.16+0.20*((p-0.15)/0.85)); }
function fibV(ld,t){ /* fibrillatory baseline: amplitude/frequency vary per lead — never the same pattern in every lead */
  var li=LEADKEYS.indexOf(ld), h1=hash(li*3.7+1), h2=hash(li*9.1+2), a=0.55+0.75*h1, f1=31+14*h2, f2=47+17*h1;
  return a*(0.045*Math.sin(t*f1+h1*9)+0.038*Math.sin(t*f2+h2*7)+0.026*hash(Math.floor(t*22)+li*13)); }
function beatV(r,ld,t){
  var P=r.P,m=leadMod(r,ld),pj=leadProj(r,ld),v=0,pr=P.pr/1000,qrs=P.qrsW/1000;
  if(P.sineK){ /* severe hyperkalaemia stage 4: no P, QRS merged with T — one broad sine-like complex, no separate T */
    var sk=pj.limb?pj.qrs:(0.35+0.65*pj.rf);
    v+=g(t,0.03,0.10,P.rAmp*0.62*sk); v+=g(t,0.21,0.16,P.rAmp*0.55*sk); return v; }
  var qOn=-qrs*0.5; /* QRS onset — spikes and measurements anchor HERE, not at the QRS centre */
  if(P.spike){ if(Math.abs(t-(qOn-0.006))<0.0035) v+=2.2; } /* ventricular spike immediately before QRS onset, very narrow */
  if(P.dualSpike){ if(Math.abs(t+(pr+0.045))<0.0035) v+=1.7; if(Math.abs(t-(qOn-0.006))<0.0035) v+=2.2; } /* AV-sequential: separate atrial spike (before P) and ventricular spike (at QRS onset) */
  /* ---- P-wave templates: normal / LAE notched+biphasic / RAE peaked / retrograde ---- */
  if(P.pAmp){
    if(P.lae&&ld==='V1'){ v+=g(t,-(pr+0.028),0.026,P.pAmp*0.85*pj.p); v+=g(t,-(pr-0.05),0.036,-P.pAmp*1.6); } /* biphasic P in V1, deep prolonged terminal negative */
    else if(P.lae&&ld==='II'){ v+=g(t,-(pr+0.038),0.030,P.pAmp*1.0*pj.p); v+=g(t,-(pr-0.032),0.030,P.pAmp*1.0*pj.p); } /* notched (double-humped) P in II */
    else if(P.rae){ var rs=(ld==='II'||ld==='III'||ld==='aVF')?1.3:((ld==='V1')?1.2:0.55); v+=g(t,-(pr+0.005),0.019,P.pAmp*rs); } /* tall PEAKED P inferiorly, tall initial component in V1, small elsewhere */
    else { var pw=P.pWide?0.055:0.028; v+=g(t,-(pr+0.005)+(pw-0.028)*1.5,pw,P.pAmp*pj.p); }
  }
  if(FROZEN&&P.fib) v+=fibV(ld,t);
  if(FROZEN&&P.saw){ var sw2=flutterSaw(t*5+0.5); if(ld==='V1')sw2*=-1.2; v+=sw2; }
  if(P.retro) v+=g(t,0.08,0.02,-0.13*Math.max(0.3,Math.abs(pj.p))); /* retrograde P just after the QRS — SVT */
  if(P.avnrt){ if(ld==='V1')v+=g(t,qrs*0.62,0.011,0.10); if(ld==='II'||ld==='III'||ld==='aVF')v+=g(t,qrs*0.62,0.011,-0.09); } /* AVNRT: pseudo-r' in V1, pseudo-S inferiorly */
  /* ---- QRS templates ---- */
  var ra=P.rAmp;
  if(m.rsr){ /* rSR' — RBBB in V1: small r, dip, tall broad R' (rabbit ears) */
    v+=g(t,-qrs*0.16,qrs*0.085,ra*.45); v+=g(t,qrs*0.05,qrs*0.07,-ra*.25); v+=g(t,qrs*0.34,qrs*0.115,ra*.82); }
  else if(m.qs){ /* QS / rS — LBBB in V1-V2: predominantly negative */
    v+=g(t,-qrs*0.28,qrs*0.09,ra*.14); v+=g(t,qrs*0.07,qrs*0.21,-ra*1.0); v+=g(t,qrs*0.62,qrs*0.14,ra*.15); }
  else if(!pj.limb){ /* precordial templates: R progression, septal q, lead-specific S */
    var Rr=ra*pj.rf*(m.bigR||1), Ss=-ra*pj.sf*0.85*(m.deepS||1);
    if(P.brug&&pj.idx<=2){ v+=g(t,-qrs*0.14,qrs*0.09,Rr*0.5); v+=g(t,qrs*0.30,qrs*0.11,Rr*0.6); } /* Brugada RBBB-like rSR' under the cove */
    else if(m.lbbbLat){ /* broad NOTCHED monophasic R — LBBB in V5-V6: two humps, NO septal q, no S */
      v+=g(t,-qrs*0.17,qrs*0.20,Rr*0.88); v+=g(t,qrs*0.23,qrs*0.20,Rr*0.97); v+=g(t,qrs*0.02,qrs*0.07,Rr*0.30); }
    else {
      if(P.qwave&&((P.qTerr==='ant'&&pj.idx<=3)||(P.qTerr==='antlat'&&pj.idx<=5))){ v+=g(t,-qrs*0.265,qrs*0.187,-ra*0.8); Rr*=0.45; }
      if(pj.idx>=4&&!P.lbbb) v+=g(t,-qrs*0.235,qrs*0.094,-ra*0.12); /* normal septal q in V5-V6 — suppressed in LBBB */
      if(pj.idx<=1) v+=g(t,-qrs*0.17,qrs*0.10,Rr*0.55);
      v+=g(t,0,qrs*0.10,Rr); v+=g(t,0,qrs*0.187,Rr*0.3); v+=g(t,qrs*0.25,qrs*0.156,Ss);
      if(m.wideS&&pj.idx===5) v+=g(t,qrs*0.44,qrs*0.21,-ra*0.52); /* RBBB: broad terminal S in V6 — independent of the limb branch */
      if(P.hcm&&pj.idx>=3) v+=g(t,-qrs*0.235,qrs*0.08,-ra*0.5);
    }
  } else { /* limb templates — vector projection, with explicit fascicular morphologies */
    var s2=ra*pj.qrs;
    if(P.lafb){ /* LAFB: qR in I/aVL, rS in II/III/aVF — morphology, not axis alone */
      if(ld==='I'){ v+=g(t,-qrs*0.24,qrs*0.09,-ra*0.16); v+=g(t,qrs*0.02,qrs*0.11,ra*0.85); }
      else if(ld==='aVL'){ v+=g(t,-qrs*0.24,qrs*0.09,-ra*0.22); v+=g(t,qrs*0.02,qrs*0.11,ra*1.0); }
      else if(ld==='aVR'){ v+=g(t,0,qrs*0.12,-ra*0.4); }
      else { var fd=(ld==='III')?1.0:0.8; v+=g(t,-qrs*0.18,qrs*0.09,ra*0.30*fd); v+=g(t,qrs*0.24,qrs*0.15,-ra*0.78*fd); } }
    else if(P.lpfb){ /* LPFB: rS in I/aVL, qR in II/III/aVF */
      if(ld==='I'||ld==='aVL'){ v+=g(t,-qrs*0.18,qrs*0.09,ra*0.32); v+=g(t,qrs*0.24,qrs*0.15,-ra*0.72); }
      else if(ld==='aVR'){ v+=g(t,0,qrs*0.12,-ra*0.4); }
      else { var fq=(ld==='II')?0.8:1.0; v+=g(t,-qrs*0.24,qrs*0.09,-ra*0.20*fq); v+=g(t,qrs*0.02,qrs*0.11,ra*0.95*fq); } }
    else if(m.lbbbLat){ /* broad NOTCHED monophasic R — LBBB in I/aVL: no septal q */
      v+=g(t,-qrs*0.17,qrs*0.20,ra*0.80); v+=g(t,qrs*0.23,qrs*0.20,ra*0.92); v+=g(t,qrs*0.02,qrs*0.07,ra*0.28); }
    else {
      if(P.qwave&&P.qTerr==='inf'&&(ld==='III'||ld==='aVF')) v+=g(t,-qrs*0.25,qrs*0.17,-ra*0.65);
      if(P.qwave&&P.qTerr==='antlat'&&(ld==='I'||ld==='aVL')) v+=g(t,-qrs*0.25,qrs*0.17,-ra*0.6);
      if(P.hcm&&(ld==='I'||ld==='aVL'||ld==='III'||ld==='aVF')) v+=g(t,-qrs*0.235,qrs*0.08,-ra*0.45);
      v+=g(t,-qrs*0.22,qrs*0.125,-s2*0.15); v+=g(t,0,qrs*0.086,s2*0.75); v+=g(t,0,qrs*0.20,s2*0.27); v+=g(t,qrs*0.27,m.wideS?qrs*0.21:qrs*0.156,-s2*(m.wideS?0.55:0.28));
      if(P.s1q3&&ld==='I') v+=g(t,qrs*0.28,qrs*0.156,-ra*0.35);
      if(P.s1q3&&ld==='III') v+=g(t,-qrs*0.235,qrs*0.11,-ra*0.4);
    }
  }
  if(P.delta) v+=g(t,-qrs*0.35,qrs*0.22,ra*0.35*(pj.limb?pj.qrs:pj.rf)); /* WPW delta wave: slurred QRS onset */
  if(P.epsilon) v+=g(t,qrs*0.6+0.015,0.012,0.12); /* ARVC epsilon wave just after the QRS */
  /* ---- ST segment + T wave ---- */
  var tW2=(P.tW||90)*(P.tako?1.5:1)*(m.tWide||1);
  var tAmp=P.tAmp*m.tScale*(m.tBoost||1)*pj.t, tPos=P.qt/1000-qrs*0.45-(70+0.55*tW2)/1000;
  var stStart=qrs*0.5, stEnd=Math.max(stStart+0.03,tPos-0.04);
  if(m.cove){ /* Brugada Type 1: high take-off, COVED downsloping ST >=2 mm falling into an inverted T */
    if(t>0&&t<tPos+0.12){ var cf=Math.max(0,1-t/(tPos+0.12)); v+=0.30*m.cove*Math.pow(cf,1.35); } }
  else if(m.dewinter){ /* de Winter: UPSLOPING ST depression from the J point into the tall T */
    if(t>stStart&&t<tPos) v+= -0.13 + 0.11*((t-stStart)/Math.max(0.01,(tPos-stStart))); }
  else if(t>stStart&&t<stEnd){ var f=Math.min(1,(t-stStart)/0.02)*Math.min(1,(stEnd-t)/0.04+0.45);
    if(P.dig&&(pj.limb?Math.abs(pj.qrs)>0.5:pj.rf>0.55)){ var fr=(t-stStart)/Math.max(0.01,(stEnd-stStart)); v+= -0.05-0.12*Math.sin(Math.PI*Math.pow(fr,0.75)); } /* digoxin: scooped reverse-tick ST in tall-R leads */
    else if(m.concave){ var fc2=(t-stStart)/Math.max(0.01,(stEnd-stStart)); v+= (m.st*0.1)*Math.max(0,f)*(0.72+0.38*Math.sin(Math.PI*fc2)); } /* pericarditis: concave (saddle) ST elevation */
    else v+= (m.st*0.1)*Math.max(0,f); }
  if(P.brug&&(ld==='V1'||ld==='V2')){ /* legacy slope removed — cove above replaces it */ }
  if(r.id==='wellens'&&(ld==='V2'||ld==='V3')) tAmp=-0.65;
  if(m.biphasicT){ v+=g(t,tPos,0.034,0.20*pj.t); v+=g(t,tPos+0.095,0.042,-0.32*pj.t); } /* Wellens Type A: biphasic T (up, then down) */
  else { v+=g(t,tPos,tW2/1000*0.45,tAmp); v+=g(t,tPos+0.035,tW2/1000*0.55,tAmp*0.32); }
  if(P.osborn) v+=g(t,qrs*0.5+0.004,0.020,0.24); /* Osborn wave: J-point hump rising directly from the terminal QRS */
  if(P.jnotch&&(['V4','V5','V6','I','II'].indexOf(ld)>=0)) v+=g(t,qrs*0.56,0.014,0.10); /* early repolarisation J-point notch/slur */
  if(P.uAmp) v+=g(t,tPos+0.27,0.032,P.uAmp*pj.t); /* U wave clearly SEPARATE from T (hypokalaemia: long QU, not long QT) */
  if(P.prDep||m.prAmp) v+=g(t,-(pr*0.55),0.045,m.prAmp||-0.07); /* PR depression — or PR elevation in aVR (pericarditis) */
  return v;
}
function rrBase(r){var rate=parseFloat(r.rate)||72; if(r.id==='chb')return 60/40; if(r.id==='avb21')return 60/48; return 60/Math.max(rate,1)}
/* deterministic irregular sequences */
function hash(n){var x=Math.sin(n*127.1)*43758.5453;return x-Math.floor(x)}
function streamV(r,ld,t){
  var P=r.P;
  if(P.flat) return 0.015*Math.sin(t*1.3)+0.008*hash(Math.floor(t*30));
  if(P.vf) return 0.5*Math.sin(t*9+2*Math.sin(t*3.1))*hash(Math.floor(t*14)+3)+0.3*Math.sin(t*23)*hash(Math.floor(t*9));
  if(P.tors){ /* TORSADES: polarity AND axis rotate beat to beat — amplitude waxes/wanes through zero as the QRS twists around the baseline (spindle), QRS width varies with the rotation */ var rrT=60/210, ph6=(t%6)/6*2*Math.PI, sn=Math.sin(ph6); return beatV({P:mk({pAmp:0,qrsW:112+28*Math.cos(ph6),rAmp:1.3*sn,tAmp:0,qt:300}),id:''},ld, ((t%rrT)+rrT)%rrT-rrT*0.5); }
  if(P.vesc){ /* ventricular escape: a sinus P appears but no beat follows — after a long pause a wide escape beat rescues the rhythm */
    var cycV=t%3.6, vvV=g(cycV,0.35,0.028,0.15*Math.max(0.2,Math.abs(leadProj(r,ld).p)));
    if(cycV>1.9&&cycV<3.5) vvV+=beatVQRS(r,ld,cycV-2.35);
    return vvV; }
  if(P.spikeNC){ /* pacemaker failure to capture: spikes march at exactly 60/min bearing no relation to the heart's own slow sinus rhythm (~52/min) */
    var rrN=60/52, bN=Math.floor(t/rrN), lN=t-bN*rrN-0.35;
    var vN=beatV({P:mk({pr:170,qrsW:90,rAmp:1.0,tAmp:.26}),id:'nsr'},ld,lN);
    var sp=t%1; vN+=g(sp,0,0.0035,2.1)+g(sp,1,0.0035,2.1);
    return vN;
  }
  if(P.tachyBrady){ /* sick sinus: AF, then termination pause, then slow wide escape beats — one repeating 9.6 s cycle */
    var T=9.6, ph=t%T, vb=fibV(ld,t); /* fibrillatory baseline throughout the AF phase */
    if(ph<3.4){ var times=[0,0.55,1.02,1.66,2.14,2.78,3.32], bi=0; for(var i2=0;i2<times.length;i2++){if(times[i2]<=ph)bi=i2}
      vb+=beatVQRS({P:mk({qrsW:90,rAmp:1.0,tAmp:.26,qt:390})},ld,ph-times[bi]-0.1); }
    else if(ph>=6.3){ var et=[6.3,8.15], ei=(ph>=et[1])?1:0; vb+=beatVQRS({P:mk({qrsW:150,rAmp:.85,tAmp:-.3,qt:430})},ld,ph-et[ei]-0.1); }
    return vb;
  }
  if(P.saw&&P.conduction===0){ /* flutter with VARIABLE AV block: QRS follows 2,3,2,4,3,2 flutter cycles, repeating */
    var vb2=flutterSaw(t*5); if(ld==='V1')vb2*=-1.2;
    var starts=[0,0.4,1.0,1.4,2.2,2.8], per=3.2, tt=t%per, si=0; for(var j2=0;j2<starts.length;j2++){if(starts[j2]<=tt)si=j2}
    vb2+=beatV(r,ld,tt-starts[si]-0.12);
    return vb2;
  }
  var rr=rrBase(r), beat=Math.floor(t/rr), ph=t-beat*rr; /* seconds since beat start; QRS at 0.35 */
  var local=ph-0.35;
  if(P.fib){ /* AF: irregularly irregular, but the jitter is centred on the displayed rate, so the mean rate is honest */
    var rrM=60/Math.max(parseFloat(r.rate)||110,1); beat=Math.floor(t/rrM);
    local=(t-beat*rrM)-0.14-(hash(beat*7+1)-0.5)*0.17;
  }
  if(P.sarr){rr=rrBase(r)*(1+0.14*Math.sin(t*2*Math.PI/4.5)); beat=Math.floor(t/rr); local=(t-beat*rr)-0.35;}
  var v=0;
  if(P.fib) v+=fibV(ld,t); /* per-lead fibrillatory baseline */
  if(P.saw){var swS=flutterSaw(t*5); if(ld==='V1')swS*=-1.2; v+=swS;}
  /* blocks & dropped beats */
  var drop=false, prShift=0;
  if(P.wenck){var cyc4=beat%4; if(cyc4===3)drop=true; prShift=cyc4*0.09;}
  if(P.mob2){if(beat%3===2)drop=true}
  if(P.block21){if(beat%2===1)drop=true}
  if(P.chb){ /* P waves march independently */
    var pa=(t%(60/75)); v+=g(pa,0.2,0.028,0.15*Math.max(0.25,Math.abs(leadProj(r,ld).p))); /* marching independent P waves — AV dissociation */
    var rrE=60/40, bE=Math.floor(t/rrE), lE=t-bE*rrE-0.35; return v+beatVQRS(r,ld,lE);
  }
  if(P.ectopic&&beat%5===0){ /* the cycle AFTER an ectopic is a pause: PAC resets the SA node (non-compensatory), PVC leaves a full compensatory pause — atrial activity only, no QRS */
    if(!P.saw) v+=g(local,-( (P.pr/1000)+0.02),0.028,P.pAmp);
    return v;
  }
  if(drop){ /* only atrial activity this cycle */
    if(!P.saw) v+=g(local+prShift,-( (P.pr/1000)+0.02),0.028,P.pAmp);
    return v;
  }
  if(P.ectopic==='pac'&&beat%5===4){ /* premature beat with an abnormal, differently-shaped P' — not just a normal beat shifted earlier */
    var clone={P:mk({pAmp:.27,pr:120,qrsW:90,rAmp:1.02,tAmp:.27,qt:400}),id:''};
    return v+beatV(clone,ld,local+0.17);
  }
  if(P.ectopic==='pvc'&&beat%5===4){ return beatV({P:mk({pAmp:0,qrsW:170,rAmp:1.25,tAmp:-.45}),id:''},ld,local+0.2); }
  var savePr=P.pr; if(prShift)P.pr=savePr+prShift*1000;
  if(P.vtAV){ /* monomorphic VT: independent sinus P waves march through at their own rate (AV dissociation) */
    var paV=(t%(60/72)); v+=g(paV,0.2,0.028,0.14*Math.max(0.25,Math.abs(leadProj(r,ld).p)));
    if(beat%6===5){ return v+beatV({P:mk({pAmp:0,qrsW:90,rAmp:1.0,tAmp:.26,qt:390})},ld,local); } /* capture beat: a sinus impulse captures the ventricles — one narrow beat */
    if(beat%6===4){ return v+beatV({P:mk({pAmp:0,qrsW:135,rAmp:.85,tAmp:-.2,qt:420})},ld,local); } /* fusion beat: sinus + ventricular wavefronts merge — intermediate width */
  }
  if(P.aivr&&beat%8===0){ return v+beatV({P:mk({pAmp:0,qrsW:120,rAmp:.9,tAmp:-.15,qt:430})},ld,local); } /* AIVR: fusion beat at onset/capture */
  v+=beatV(r,ld,local - prShift);
  if(P.alt&&beat%2===1)v*=0.55; /* electrical alternans: alternate beats are smaller */
  P.pr=savePr;
  return v;
}
function beatVQRS(r,ld,local){var c={P:mk({pAmp:0,qrsW:r.P.qrsW,rAmp:r.P.rAmp,tAmp:r.P.tAmp,qt:r.P.qt}),id:''};return beatV(c,ld,local)}
function phaseIn(t,rr){var c=t/rr;return (c-Math.floor(c))*rr-0.35}

/* ============ CANVAS ECG ============ */
function setupCanvas(cv,h){var dpr=window.devicePixelRatio||1;var w=cv.clientWidth;var W=Math.max(1,Math.round(w*dpr)),H=Math.max(1,Math.round(h*dpr));if(cv.width!==W||cv.height!==H){cv.width=W;cv.height=H}var ctx=cv.getContext('2d');ctx.setTransform(dpr,0,0,dpr,0,0);return{ctx:ctx,w:w,h:h}}
/* ONE physical calibration for the whole viewer: PXMM screen pixels = 1 mm of ECG paper.
   Horizontal: pxPerSec = PXMM × paper speed (25 or 50 mm/s).
   Vertical: gain 10 mm/mV = PXMM × 10 px per mV. Grid, trace and labels all derive from
   this single constant, so a 1 mV signal is exactly 10 small squares tall and 1 second
   is exactly 25 (or 50) small squares wide — measurements on screen are true. */
var PXMM=4;
function drawGrid(ctx,w,h){ctx.fillStyle=getCss('--paper');ctx.fillRect(0,0,w,h);var pxmm=PXMM;
 ctx.strokeStyle=getCss('--grid1');ctx.lineWidth=.5;ctx.beginPath();for(var x=0;x<w;x+=pxmm){ctx.moveTo(x,0);ctx.lineTo(x,h)}for(var y=0;y<h;y+=pxmm){ctx.moveTo(0,y);ctx.lineTo(w,y)}ctx.stroke();
 ctx.strokeStyle=getCss('--grid2');ctx.lineWidth=.8;ctx.beginPath();for(var x2=0;x2<w;x2+=pxmm*5){ctx.moveTo(x2,0);ctx.lineTo(x2,h)}for(var y2=0;y2<h;y2+=pxmm*5){ctx.moveTo(0,y2);ctx.lineTo(w,y2)}ctx.stroke();}
function drawGridPx(ctx,w,h,pxmm){if(!(pxmm>0))pxmm=4;ctx.fillStyle=getCss('--paper');ctx.fillRect(0,0,w,h);
 ctx.strokeStyle=getCss('--grid1');ctx.lineWidth=.5;ctx.beginPath();for(var x=0;x<w;x+=pxmm){ctx.moveTo(x,0);ctx.lineTo(x,h)}for(var y=0;y<h;y+=pxmm){ctx.moveTo(0,y);ctx.lineTo(w,y)}ctx.stroke();
 ctx.strokeStyle=getCss('--grid2');ctx.lineWidth=.8;ctx.beginPath();for(var x2=0;x2<w;x2+=pxmm*5){ctx.moveTo(x2,0);ctx.lineTo(x2,h)}for(var y2=0;y2<h;y2+=pxmm*5){ctx.moveTo(0,y2);ctx.lineTo(w,y2)}ctx.stroke();}
function getCss(v){return getComputedStyle(document.documentElement).getPropertyValue(v).trim()}
var mainCv=document.getElementById('ecgMain'), beatCv=document.getElementById('ecgBeat'), cA=document.getElementById('ecgA'), cB=document.getElementById('ecgB');
var traceBuf=[], traceBufNSR=[];
function drawScrolling(){
  var mh=window.innerWidth<640?270:240;
  var s=setupCanvas(mainCv,mh);drawGrid(s.ctx,s.w,s.h);
  plotBuf(s.ctx,s.w,s.h,traceBuf,lead);
  if(compare){var a=setupCanvas(cA,150);drawGrid(a.ctx,a.w,a.h);plotBuf(a.ctx,a.w,a.h,traceBufNSR,'II');
    var b=setupCanvas(cB,150);drawGrid(b.ctx,b.w,b.h);plotBuf(b.ctx,b.w,b.h,traceBuf,lead);}
}
var SAMPLE_RATE=240; /* samples per simulated second — high enough for a smooth, pen-like trace */
function liveWander(t){ /* gentle breathing baseline wander + faint muscle ripple, like a real recording */
  return 0.038*Math.sin(t*2*Math.PI*0.27)+0.014*Math.sin(t*2*Math.PI*1.9+0.6)+0.007*Math.sin(t*43)+0.005*Math.sin(t*61+2);
}
function plotBuf(ctx,w,h,buf,ld){
  var midY=h*0.58, pxPerSec=PXMM*paper, scale=PXMM*10, pps=pxPerSec/SAMPLE_RATE, trace=getCss('--trace');
  function tracePath(alpha,lw){ctx.globalAlpha=alpha;ctx.strokeStyle=trace;ctx.lineWidth=lw;ctx.lineJoin='round';ctx.lineCap='round';ctx.beginPath();
    for(var i=0;i<buf.length;i++){var x=w-(buf.length-i)*pps;if(x<-4)continue;var y=midY-buf[i]*scale;if(i===0||x===-4)ctx.moveTo(x,y);else ctx.lineTo(x,y)}
    ctx.stroke();ctx.globalAlpha=1;}
  tracePath(0.16,5); /* soft ink bleed under the line, like a real pen/monitor trace */
  tracePath(1,2.1);
  if(buf.length){ /* bright glowing writing head at the newest point */
    var hx=w-pps, hy=midY-buf[buf.length-1]*scale;
    ctx.save();ctx.shadowColor=trace;ctx.shadowBlur=12;ctx.fillStyle=trace;ctx.beginPath();ctx.arc(hx,hy,3.2,0,7);ctx.fill();ctx.restore();
    ctx.fillStyle='rgba(255,247,245,.55)';ctx.fillRect(hx+5,0,26,h); /* faint sweep gap ahead of the head, like a real monitor */
  }
  ctx.fillStyle=getCss('--muted');ctx.font='11px Verdana';ctx.fillText(ld+' · '+paper+' mm/s · 10 mm/mV',8,16);
}
function heartPhase(r,t){
  if(r.P.flat||r.P.vf) return r.P.vf?3:4;
  var rr=rrBase(r), ph=((t%rr)+rr)%rr, qrsAt=0.35;
  var d=ph-qrsAt;
  if(d>-0.22&&d<-0.03)return 0; if(d>=-0.03&&d<0.06)return 1; if(d>=0.06&&d<0.28)return 2; return 4;
}
function updateHeart(){
  var ph=heartPhase(cur,simT);
  var atria=document.getElementById('atriaGlow'),vent=document.getElementById('ventGlow'),bun=document.getElementById('bundles'),bunGlow=document.getElementById('bundleGlow'),sa=document.getElementById('saNode'),av=document.getElementById('avNode'),bx=document.getElementById('blockX'),body=document.getElementById('heartScale'),txt=document.getElementById('phaseTxt');
  atria.style.opacity=(ph===0?0.6:(cur.P.vf?0.35:0)); vent.style.opacity=(ph===2?0.55:(ph===1?0.2:(cur.P.vf?0.3:0))); bunGlow.style.opacity=(ph===1?0.55:0);
  bun.style.opacity=(ph===1?1:0.3); sa.classList.toggle('big',ph===0); av.classList.toggle('big',ph===1);
  document.getElementById('chRA').classList.toggle('lit',ph===0); document.getElementById('chLA').classList.toggle('lit',ph===0);
  document.getElementById('chRV').classList.toggle('lit',ph===2); document.getElementById('chLV').classList.toggle('lit',ph===2);
  body.style.transform=(ph===2)?'scale(1.035)':'scale(1)';
  var blocked=['avb1','mobitz1','mobitz2','avb21','chb'].indexOf(cur.id)>=0;
  bx.style.display=(blocked&&(ph===0||ph===1))?'block':'none';
  var labels=['P wave — SA node fires, atria depolarise','PR segment — AV node delays, impulse crosses the bundles','QRS + T — ventricles depolarise, contract, then repolarise','Chaotic activity — no organised contraction','Resting — waiting for the next impulse'];
  txt.textContent=labels[ph];
}
function loop(ts){
  if(lastTs==null)lastTs=ts; var dt=Math.min((ts-lastTs)/1000,0.05); lastTs=ts; /* elapsed time capped: after a backgrounded tab the simulator resumes cleanly instead of generating a huge burst of samples */
  if(playing){ simT+=dt*speed;
    var step=dt*speed;
    var n=Math.max(1,Math.round(step*SAMPLE_RATE));
    for(var i=0;i<n;i++){var tt=simT-step+step*(i+1)/n; var wob=liveWander(tt);
      traceBuf.push(streamV(cur,lead,tt)+wob); traceBufNSR.push(streamV(byId.nsr,'II',tt)+wob);}
    var maxLen=5600; if(traceBuf.length>maxLen){var ex=traceBuf.length-maxLen;traceBuf.copyWithin(0,ex);traceBuf.length-=ex;traceBufNSR.copyWithin(0,ex);traceBufNSR.length-=ex;} /* fixed-capacity in-place trim — no per-frame splice/reallocation */
    drawScrolling(); updateHeart();
    document.getElementById('hrRead').textContent='♥ '+cur.rate+' · Lead '+lead;
  }
  requestAnimationFrame(loop);
}

/* ============ FROZEN BEAT + MARKERS ============ */
/* Freeze captures the ACTUAL beat from the live monitor buffer: we locate the most
   recent complete R peak in traceBuf and keep the raw samples around it (baseline
   wander and all), so the diagram below shows the precise waveform that was on
   screen — not a freshly generated representative beat. */
var captured=null, anatSel=null;
function captureBeat(){
  captured=null;
  if(cur.P.flat||cur.P.vf||cur.P.tors) return false;
  var buf=traceBuf; if(buf.length<SAMPLE_RATE*4) return false;
  var rrS=rrBase(cur), winBack=Math.round(0.36*SAMPLE_RATE);
  var searchEnd=buf.length-Math.round(1.25*SAMPLE_RATE);
  var span=Math.max(60,Math.round(rrS*SAMPLE_RATE)), best=-1, bestV=-1e9;
  for(var i=Math.max(0,searchEnd-span);i<searchEnd;i++){if(buf[i]>bestV){bestV=buf[i];best=i}} /* R peak = tallest positive peak; a deep S or a negative artefact can no longer be mistaken for it */
  if(best<winBack) return false;
  var start=best-winBack, end=Math.min(buf.length,best+Math.round(1.7*SAMPLE_RATE));
  captured={id:cur.id,lead:lead,t0ms:-(winBack)/SAMPLE_RATE*1000,samples:buf.slice(start,end)};
  return true;
}
function traceSample(ms){
  var v=beatSample(ms);
  var isCap=!!(captured&&captured.id===cur.id&&captured.lead===lead);
  if(isCap){ if(v===null){var rrS=rrBase(cur);v=streamV(cur,lead,Math.round(100/rrS)*rrS+0.35+ms/1000);} }
  else if(ms<-430||ms>980){var rrS2=rrBase(cur);v=streamV(cur,lead,Math.round(100/rrS2)*rrS2+0.35+ms/1000);}
  return v;
}
/* The one beat the frozen diagram teaches: for ectopy it is the ectopic beat
   itself (the wide PVC, the early PAC), and for complete heart block it is
   the ventricular escape beat on its own — P waves march independently and
   no single P belongs to it, so none is drawn attached to it. */
function beatParams(){
  var P=cur.P;
  if(P.ectopic==='pvc') return mk({pAmp:0,qrsW:160,rAmp:1.25,tAmp:-.45,qt:P.qt});
  if(P.ectopic==='pac') return mk({pAmp:.27,pr:120,qrsW:90,rAmp:1.02,tAmp:.27,qt:P.qt});
  if(P.chb) return mk({pAmp:0,qrsW:P.qrsW,rAmp:P.rAmp,tAmp:P.tAmp,qt:P.qt});
  return P;
}
function beatSample(ms){
  if(captured&&captured.id===cur.id&&captured.lead===lead){
    var pos=(ms-captured.t0ms)/(1000/SAMPLE_RATE), i=Math.floor(pos);
    if(i<0||i>=captured.samples.length-1) return null;
    var f=pos-i; return captured.samples[i]*(1-f)+captured.samples[i+1]*f;
  }
  var BP=beatParams(), r=(BP===cur.P)?cur:{P:BP,id:''};
  FROZEN=true; var vv=beatV(r,lead,ms/1000); FROZEN=false; return vv;
}
function drawBeat(){
  var s=setupCanvas(beatCv,720),ctx=s.ctx;
  var H=s.h, W=s.w;
  var P=beatParams(), pr=P.pr||160, qrs=P.qrsW, qt=P.qt;
  var rrMs=rrBase(cur)*1000;
  /* CALIBRATION — one physical system, magnified like a lens over the paper.
     The frozen view is a uniformly magnified sheet of the same ECG paper:
     every small square is still exactly 1 mm of paper = 40 ms at 25 mm/s
     (20 ms at 50 mm/s) across, and 0.1 mV high at exactly 10 mm/mV — the
     grid, the trace, the calipers and the brackets all derive from the one
     pxPerMs below, so a measurement taken on screen is true. The window is
     deliberately narrow (~1.3 s) and the beat is drawn ONCE, large and
     centred: outside the beat itself the strip runs as flat baseline, so no
     second beat can crowd the labels. Each label owns a private horizontal
     lane (no two labels share a lane), each leader is one short straight
     line ending in a dot on its exact point, and leaders sit at
     x-positions that can never cross. S and J point — only ~20-40 ms apart
     on the trace — are pulled far apart as labels: S sits in a lane well
     below-LEFT with a leader to the S nadir (green), the J point in a lane
     well below-RIGHT and further down with a leader to the exact end of
     the QRS on the baseline (orange). */
  var mL=W<420?10:20, mR=W<420?10:20, drawW=W-mL-mR;
  var msPerSq=(paper===50?20:40);
  var targetWin=(paper===50?980:1280);
  var pxPerMs=Math.min(drawW/targetWin,(paper===50?0.60:0.30));
  var winMs=drawW/pxPerMs;
  var pxmmB=pxPerMs*msPerSq; /* screen px per small square (1 mm of paper) */
  var t0=-Math.round(winMs*0.42), t1=t0+winMs;
  function X(ms){return mL+(ms-t0)*pxPerMs}
  var midY=296, scale=pxmmB*10; /* 10 small squares per mV = 10 mm/mV */
  drawGridPx(ctx,W,H,pxmmB);
  var showW=document.getElementById('mkWaves').checked, showI=document.getElementById('mkIntervals').checked, showS=document.getElementById('mkSeg').checked, showC=document.getElementById('mkCal').checked;
  var abn=cur.abn, m=leadMod(cur,lead);
  var fs=W<420?10.5:11.5, fontStr='bold '+fs+'px Verdana';
  ctx.textAlign='center';
  function pill(cx,cy,txt,color){
    var f=fontStr; ctx.font=f; var wd=ctx.measureText(txt).width+16;
    if(wd>W-12){var nf=Math.max(8,fs*(W-12)/wd); f='bold '+nf.toFixed(1)+'px Verdana'; ctx.font=f; wd=ctx.measureText(txt).width+16}
    cx=Math.max(wd/2+6,Math.min(W-wd/2-6,cx)); /* a pill is NEVER cut off at an edge */
    var ht=20; ctx.beginPath(); if(ctx.roundRect)ctx.roundRect(cx-wd/2,cy-ht/2,wd,ht,10); else ctx.rect(cx-wd/2,cy-ht/2,wd,ht);
    ctx.fillStyle='rgba(255,255,255,.98)'; ctx.fill(); ctx.strokeStyle=color; ctx.lineWidth=1.2; ctx.stroke();
    ctx.fillStyle=color; ctx.fillText(txt,cx,cy+fs*0.36); return wd;
  }
  function dot(x,y,color){ctx.fillStyle=color;ctx.beginPath();ctx.arc(x,y,3.4,0,7);ctx.fill();ctx.strokeStyle='#fff';ctx.lineWidth=1.4;ctx.stroke()}
  function bracket(x1,x2,y,txt,color){if(x2-x1<8)return;ctx.strokeStyle=color;ctx.lineWidth=1.6;ctx.beginPath();ctx.moveTo(x1,y);ctx.lineTo(x2,y);ctx.moveTo(x1,y-5);ctx.lineTo(x1,y+5);ctx.moveTo(x2,y-5);ctx.lineTo(x2,y+5);ctx.stroke();pill((x1+x2)/2,y+17,txt,color)}
  function calipers(){if(!showC)return;var ax=mL+calA*drawW, bx=mL+calB*drawW;
    /* calipers live only in the trace zone: below the R-R strip, above the
       interval brackets; the opaque label pills are drawn after them, so a
       red line can never strike through label text */
    var yTop=58, yBot=560;
    [ax,bx].forEach(function(x){ctx.strokeStyle=getCss('--accent2');ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(x,yTop+12);ctx.lineTo(x,yBot);ctx.stroke();ctx.fillStyle=getCss('--accent2');ctx.beginPath();ctx.moveTo(x-7,yTop);ctx.lineTo(x+7,yTop);ctx.lineTo(x,yTop+12);ctx.fill();ctx.beginPath();ctx.arc(x,yBot,3.5,0,7);ctx.fill()});
    var msApart=Math.abs(calB-calA)*drawW/pxPerMs, sqMs=(paper===50?20:40), lgMs=(paper===50?100:200);
    document.getElementById('calRead').textContent='Calipers measure '+Math.round(msApart)+' ms ('+(msApart/sqMs).toFixed(1)+' small squares · '+(msApart/lgMs).toFixed(2)+' large squares)';}
  beatCv._mL=mL; beatCv._drawW=drawW; beatCv._pxPerMs=pxPerMs; beatCv._t0=t0;
  /* --- flat / chaotic rhythms have no single beat to label --- */
  if(P.flat||P.vf){
    ctx.strokeStyle=getCss('--trace');ctx.lineWidth=2.2;ctx.lineJoin='round';ctx.beginPath();
    for(var fms=t0;fms<=t1;fms+=4){var fv=P.flat?0.012*Math.sin(fms/90):streamV(cur,lead,8+fms/1000);var fx=X(fms),fy=midY-fv*scale;if(fms===t0)ctx.moveTo(fx,fy);else ctx.lineTo(fx,fy)}
    ctx.stroke();
    calipers();
    pill(W/2,midY+88,P.flat?'No electrical activity — flat line':'Chaotic activity — no identifiable waves',getCss('--bad'));
    ctx.textAlign='left'; return;
  }
  if(P.tors){ /* torsades has no ordinary QRS to annotate — draw the twisting strip itself */
    ctx.strokeStyle=getCss('--trace');ctx.lineWidth=2.2;ctx.lineJoin='round';ctx.beginPath();
    for(var tms=t0;tms<=t1;tms+=6){var tv=streamV(cur,lead,40+tms/1000);var tx=X(tms),ty=midY-tv*scale;if(tms===t0)ctx.moveTo(tx,ty);else ctx.lineTo(tx,ty)}
    ctx.stroke();
    calipers();
    pill(W/2,midY+96,'Polymorphic VT — the QRS amplitude twists around the baseline; there is no single beat to measure',getCss('--bad'));
    ctx.textAlign='left'; return;
  }
  /* --- fiducial points measured from the waveform actually drawn (captured samples when frozen) --- */
  var F=fiducials();
  var pos;
  if(F){pos={pOn:F.pOn,pPk:F.pPk,qOn:F.qrsOn,rMs:F.rMs,qOff:F.qrsOff,tPk:F.tPk,tEnd:F.tEnd,nextR:F.nextR,rNeg:!!F.rNeg,
    prV:(F.pOn!=null?Math.round(F.qrsOn-F.pOn):null),qrsV:Math.round(F.qrsOff-F.qrsOn),qtV:(F.tEnd!=null?Math.round(F.tEnd-F.qrsOn):null),rrV:(F.nextR!=null?Math.round(F.nextR-F.rMs):Math.round(rrMs))};}
  else{var fOn=-Math.round(qrs*0.45), prOK=!/^—|^Varies/.test(cur.pr); pos={pOn:(prOK?fOn-pr:null),pPk:(prOK?fOn-pr+50:null),qOn:fOn,rMs:0,qOff:fOn+qrs,tPk:qt-qrs*0.45-(70+0.55*(P.tW||90)*(P.tako?1.5:1)),tEnd:fOn+qt,nextR:rrMs,prV:(prOK?pr:null),qrsV:qrs,qtV:qt,rrV:Math.round(rrMs)};}
  pos.rrV=Math.round(rrMs); pos.nextR=pos.rMs+pos.rrV; /* the R–R shown is the interval of the stated rate */
  /* --- the S nadir and Q nadir, found on the trace itself: S is the deepest
         point AFTER the R peak and BEFORE the J point; the J point is qrsOff,
         where the trace is back on the baseline. They are different points
         and are labelled from opposite sides so they can never be confused. --- */
  var sMs=null,sVal=0,qMs=null,qVal=0, mm2, vv2;
  sVal=1e9; for(mm2=pos.rMs;mm2<=pos.qOff;mm2+=2){vv2=traceSample(mm2); if(vv2!==null&&vv2!==undefined&&vv2<sVal){sVal=vv2;sMs=mm2}}
  if(sMs==null||sVal>-0.04){sMs=null;sVal=0}
  qVal=1e9; for(mm2=pos.qOn;mm2<=pos.rMs;mm2+=2){vv2=traceSample(mm2); if(vv2!==null&&vv2!==undefined&&vv2<qVal){qVal=vv2;qMs=mm2}}
  if(qMs==null||qVal>-0.04){qMs=null;qVal=0}
  /* --- interactive anatomy: shade the selected part of the beat --- */
  if(anatSel){
    var ranges={P:[(pos.pOn||pos.qOn-160)-25,pos.qOn],QRS:[pos.qOn-12,pos.qOff+14],ST:[pos.qOff,(pos.tPk||pos.qOff+120)-45],T:[(pos.tPk||400)-95,(pos.tPk||400)+115]}, rg=ranges[anatSel];
    if(rg){ctx.fillStyle='rgba(37,99,235,.10)';ctx.fillRect(X(rg[0]),58,X(rg[1])-X(rg[0]),560-58);
    ctx.strokeStyle='rgba(37,99,235,.45)';ctx.lineWidth=1;ctx.strokeRect(X(rg[0]),58,X(rg[1])-X(rg[0]),560-58);}
  }
  /* --- ONE beat only: the trace is drawn for this beat alone; before the P
         wave and after the T (or U) wave the strip runs as flat baseline, so
         no neighbouring beat ever enters the diagram --- */
  var cutHi=(pos.tEnd!=null?pos.tEnd:pos.qOn+qt)+(P.uAmp?330:180);
  var cutLo=(pos.pOn!=null?pos.pOn:pos.qOn-160)-150;
  var overlap=(pos.nextR!=null&&pos.nextR<=cutHi+60); /* very fast rhythms genuinely overlap — draw them whole */
  ctx.strokeStyle=getCss('--trace');ctx.lineWidth=2.4;ctx.lineJoin='round';ctx.lineCap='round';ctx.beginPath();
  var penUp=true;
  for(var ms=t0;ms<=t1;ms+=2){var v; if(!overlap&&(ms>cutHi||ms<cutLo))v=0; else v=traceSample(ms); var x=X(ms); if(v===null||v===undefined){penUp=true;continue} var y=midY-v*scale; if(penUp){ctx.moveTo(x,y);penUp=false}else ctx.lineTo(x,y)}
  ctx.stroke();
  /* dashed marker for the next R when it falls inside the window (fast rates) */
  var nextVisible=(pos.nextR!=null&&X(pos.nextR)<W-mR-4);
  if(nextVisible){ctx.strokeStyle=getCss('--muted');ctx.lineWidth=1.2;ctx.setLineDash([4,4]);ctx.beginPath();ctx.moveTo(X(pos.nextR),midY-72);ctx.lineTo(X(pos.nextR),midY+42);ctx.stroke();ctx.setLineDash([]);}
  var acc=getCss('--accent'), bad=getCss('--bad'), amb=getCss('--amber');
  function col(key){return abn===key?bad:acc}
  function traceY(atMs){var tv2=traceSample(atMs);return midY-(tv2||0)*scale}
  /* --- interval brackets, each in its own reserved strip: R-R alone at the
         top (running to the right edge with an arrow when the next beat is
         outside this one-beat window), QRS / PR / QT stacked at the bottom --- */
  if(showI){
    var rrX1=X(pos.rMs), rrX2=nextVisible?X(pos.nextR):W-mR-2;
    ctx.strokeStyle=col('R–R');ctx.lineWidth=1.6;ctx.beginPath();ctx.moveTo(rrX1,26);ctx.lineTo(rrX2,26);ctx.moveTo(rrX1,21);ctx.lineTo(rrX1,31);ctx.stroke();
    if(nextVisible){ctx.beginPath();ctx.moveTo(rrX2,21);ctx.lineTo(rrX2,31);ctx.stroke();}
    else{ctx.fillStyle=col('R–R');ctx.beginPath();ctx.moveTo(rrX2,26);ctx.lineTo(rrX2-9,21.5);ctx.lineTo(rrX2-9,30.5);ctx.closePath();ctx.fill();}
    pill((rrX1+rrX2)/2,43,'R–R '+pos.rrV+' ms',col('R–R'));
    bracket(X(pos.qOn),X(pos.qOff),576,'QRS '+pos.qrsV+' ms',col('QRS'));
    if(pos.prV!=null&&pos.pOn!=null)bracket(X(pos.pOn),X(pos.qOn),620,'PR '+pos.prV+' ms',col('PR'));
    if(pos.qtV!=null&&pos.tEnd!=null){var qtcC=qtcCalc(pos.qtV,pos.rrV); bracket(X(pos.qOn),X(pos.tEnd),664,isNaN(parseInt(cur.qtc))?('QT '+pos.qtV+' ms'):('QT '+pos.qtV+' ms → QTc '+qtcC+' ms'),col('QT'));}
  }
  /* calipers under the labels, so a caliper line can never strike through label text */
  calipers();
  /* --- labels: every label owns a private lane. Above the trace, top to
         bottom: R, P, T (and U when present). Below the trace, top to
         bottom: Q, PR segment, S (pulled LEFT), J point (pulled RIGHT and
         one lane deeper), ST segment. Because the beat is zoomed, each pill
         sits almost directly above/below its own point, so every leader is
         short, straight, and ends in a dot on the exact point — and since
         no two leaders share an x-range at the same heights, none cross. --- */
  var LBL=[];
  function addLbl(txt,color,ax,ay,cx,cy){LBL.push({txt:txt,color:color,ax:ax,ay:ay,cx:cx,cy:cy})}
  if(showW){
    if(!pos.rNeg)addLbl('R wave',col('QRS'),X(pos.rMs),traceY(pos.rMs),X(pos.rMs),100); /* no upright R exists in a predominantly negative complex (rS/QS in this lead) — the nadir is labelled S, never R */
    if(pos.pPk!=null)addLbl('P wave',col('P wave'),X(pos.pPk),traceY(pos.pPk),X(pos.pPk),144);
    if(pos.tPk!=null)addLbl('T wave',col('T wave'),X(pos.tPk),traceY(pos.tPk),X(pos.tPk),188);
    if(P.delta){var dMs=pos.rMs-(P.qrsW||130)*0.35; addLbl('Delta wave',col('PR'),X(dMs),traceY(dMs),X(dMs),232);} /* delta anchor = centre of the slurred upstroke itself (the delta gaussian sits at −0.35·QRS from the R peak) */
    if(P.uAmp&&pos.tPk!=null)addLbl('U wave',col('U wave'),X(pos.tPk+230),traceY(pos.tPk+230),X(pos.tPk+230),232);
    if(qMs!=null&&!pos.rNeg&&Math.abs(qVal)<=2.5*Math.abs(traceSample(pos.rMs)||0))addLbl('Q wave',col('QRS'),X(qMs),traceY(qMs),X(qMs)-8,364); /* no Q label on a negative complex (its nadir is the S/QS, already labelled S), and none when the "q" found is really the main QS deflection dwarfing a tiny terminal r (aVR) — a genuine Q, even a deep HCM/MI one, stays within ~2× of its R */
    if(sMs!=null)addLbl('S wave',col('QRS'),X(sMs),traceY(sMs),X(sMs)-78,444); /* S: below-LEFT, green, leader up-right to the nadir */
  }
  if(showS){
    /* PR SEGMENT — by definition the flat stretch from the END of the P wave
       to the START of the QRS. It is NOT the midpoint of the PR interval
       (that point sits inside the P wave, and an earlier version anchored
       the label there — in WPW the leader then wandered onto the QRS).
       Find the true end of the P wave on the trace itself: walk forward
       from the P peak until the trace returns to the baseline. */
    if(pos.pPk!=null){
      var pkV=traceSample(pos.pPk), aThr=Math.max(0.018,Math.abs(pkV||0)*0.12), pEnd=null, mm3;
      for(mm3=pos.pPk+4;mm3<pos.qOn;mm3+=2){var pv3=traceSample(mm3); if(pv3!==null&&pv3!==undefined&&Math.abs(pv3)<aThr){pEnd=mm3;break}}
      var prSegMs;
      if(pEnd!=null){prSegMs=(pEnd+pos.qOn)/2; /* midpoint of the true segment: P end → QRS onset */}
      else{ /* no isoelectric gap at all — WPW / very short PR: the P wave
               merges straight into the delta slur, so the segment is
               effectively absent. Anchor on the shoulder where the P wave
               ends and the delta upstroke begins (the lowest point between
               the P peak and the QRS onset), immediately before the QRS —
               never on the P peak and never on the QRS itself. */
        var bMs=pos.qOn-4,bV=1e9; for(mm3=pos.pPk+10;mm3<=pos.qOn-2;mm3+=2){var qv3=traceSample(mm3); if(qv3!==null&&qv3!==undefined&&Math.abs(qv3)<bV){bV=Math.abs(qv3);bMs=mm3}} prSegMs=bMs;
      }
      addLbl('PR segment',col('PR'),X(prSegMs),traceY(prSegMs),X(prSegMs),408);
    }
    addLbl('J point',abn==='J point'?bad:amb,X(pos.qOff),traceY(pos.qOff),X(pos.qOff)+78,504); /* J: below-RIGHT, deeper lane, orange, leader up-left to the exact QRS end on the baseline */
    /* ST SEGMENT — by definition from the J point to the ONSET of the T
       wave, not to its peak. The T onset is derived from the T width the
       waveform is actually built with (peak − 0.9·T-width ≈ 2σ of the T
       gaussian). Where the ST segment is almost absent (hypercalcaemia,
       short QT) the anchor sits just after the J point instead of riding
       up the T wave's upstroke. */
    var stMid;
    if(pos.tPk!=null){var tWeff=(P.tW||90)*(P.tako?1.5:1), tOnMs=Math.max(pos.qOff+8,pos.tPk-0.9*tWeff); stMid=(tOnMs-pos.qOff>=16)?(pos.qOff+tOnMs)/2:pos.qOff+6;}
    else stMid=pos.qOff+60;
    var stTxt='ST segment'+(m.st?' ('+(m.st>0?'↑ ':'↓ ')+Math.abs(m.st).toFixed(1)+' mm)':'');
    addLbl(stTxt,abn==='ST'?bad:amb,X(stMid),traceY(stMid),X(stMid)+30,540);
  }
  /* --- ordering sweep for the below-trace labels: pill left-to-right order
         must match anchor left-to-right order, otherwise two leaders cross
         and each pill looks as if it points at the other's wave (this is
         how "PR segment" once appeared to point at the S wave). Walk the
         below-trace pills in anchor order and push each pill just far
         enough right that it clears its neighbour whenever their lanes
         are close enough to collide; then clamp the chain back inside
         the canvas from the right. Leaders stay short and uncrossed. --- */
  LBL.forEach(function(L){ctx.font=fontStr;L.wd=ctx.measureText(L.txt).width+16});
  var below=LBL.filter(function(L){return L.cy>midY}).sort(function(a,b){return a.ax-b.ax});
  for(var bi=1;bi<below.length;bi++){var pvL=below[bi-1],cuL=below[bi]; if(Math.abs(cuL.cy-pvL.cy)<56){var needCx=pvL.cx+(pvL.wd+cuL.wd)/2+6; if(cuL.cx<needCx)cuL.cx=needCx;}}
  for(var bj=below.length-1;bj>=0;bj--){var Lb=below[bj],mxCx=W-Lb.wd/2-6; if(Lb.cx>mxCx){var shb=Lb.cx-mxCx; Lb.cx=mxCx; if(bj>0&&Math.abs(Lb.cy-below[bj-1].cy)<56)below[bj-1].cx-=shb;}}
  LBL.forEach(function(L){
    ctx.strokeStyle=L.color;ctx.lineWidth=1.1;ctx.globalAlpha=.8;ctx.beginPath();
    ctx.moveTo(L.ax,L.ay);ctx.lineTo(L.cx,L.cy+(L.ay>L.cy?11:-11));ctx.stroke();ctx.globalAlpha=1;
    dot(L.ax,L.ay,L.color);
  });
  LBL.forEach(function(L){pill(L.cx,L.cy,L.txt,L.color)});
  ctx.textAlign='left';
}
var dragCal=null, downX=null, downY=null;
function calGeom(){return{mL:beatCv._mL||46,dw:beatCv._drawW||Math.max(60,beatCv.clientWidth-64)}}
function moveCal(e){if(!dragCal)return;var rect=beatCv.getBoundingClientRect();var g=calGeom();var f=(e.clientX-rect.left-g.mL)/g.dw;f=Math.max(0,Math.min(1,f));if(dragCal==='A')calA=f;else calB=f;drawBeat()}
beatCv.addEventListener('pointerdown',function(e){var rect=beatCv.getBoundingClientRect();var x=e.clientX-rect.left;var g=calGeom();var ax=g.mL+calA*g.dw,bx=g.mL+calB*g.dw;downX=e.clientX;downY=e.clientY;
  /* generous 26px touch target around each caliper line; a tap anywhere else explores the beat's anatomy */
  if(Math.min(Math.abs(x-ax),Math.abs(x-bx))<26){dragCal=(Math.abs(x-ax)<Math.abs(x-bx))?'A':'B';try{beatCv.setPointerCapture(e.pointerId)}catch(err){} moveCal(e)}else dragCal=null});
beatCv.addEventListener('pointermove',moveCal);
beatCv.addEventListener('pointerup',function(e){var wasDrag=dragCal;dragCal=null;
  if(!wasDrag&&downX!==null&&Math.abs(e.clientX-downX)<8&&Math.abs(e.clientY-downY)<8){
    var rect=beatCv.getBoundingClientRect(), g=calGeom(), ms=(beatCv._t0||-360)+((e.clientX-rect.left-g.mL)/(beatCv._pxPerMs||1));
    var P=cur.P, pr=P.pr||160, qrs=P.qrsW, tPosMs=qrs*0.55+P.qt*0.62, key=null;
    if(ms>=-(pr+90)&&ms<-25)key='P'; else if(ms>=-45&&ms<qrs*0.6+25)key='QRS'; else if(ms>=qrs*0.55&&ms<tPosMs-45)key='ST'; else if(ms>=tPosMs-95&&ms<tPosMs+130)key='T';
    if(key)setAnatomy(anatSel===key?null:key);
  }
  downX=null;downY=null});

/* ============ UI BUILD ============ */
var SYNONYMS={af:['atrial fibrillation'],afib:['atrial fibrillation'],mi:['myocardial infarction','infarct','stemi','nstemi'],wpw:['wolff-parkinson-white','wolff','pre-excitation','delta wave'],bbb:['bundle branch block'],lbbb:['left bundle branch block'],rbbb:['right bundle branch block'],'heart block':['av block','atrioventricular'],chb:['complete heart block'],svt:['supraventricular tachycardia'],vt:['ventricular tachycardia'],vf:['ventricular fibrillation'],flutter:['atrial flutter'],stemi:['myocardial infarction','st elevation'],nstemi:['myocardial infarction']};
function rhythmMatches(r,q){
  var looks=Array.isArray(r.look)?r.look:(r.look?[String(r.look)]:[]);
  var whys=Array.isArray(r.why)?r.why.join(' '):(r.why||'');
  var hay=(r.name+' '+r.cat+' '+looks.join(' ')+' '+whys+' '+(r.trap||'')).toLowerCase();
  if(hay.indexOf(q)>=0)return true;
  var terms=[], keys=Object.keys(SYNONYMS);
  for(var i=0;i<keys.length;i++){var k=keys[i]; if(q===k||q.indexOf(k)>=0||q.split(/\s+/).indexOf(k)>=0){terms=terms.concat(SYNONYMS[k]);}}
  for(var t=0;t<terms.length;t++){if(hay.indexOf(terms[t])>=0)return true;}
  var words=q.split(/\s+/).filter(function(w){return w.length>0});
  if(words.length>1 && words.every(function(w){return hay.indexOf(w)>=0}))return true;
  return false;
}
function renderList(){
  var q=(document.getElementById('search').value||'').toLowerCase().trim(), box=document.getElementById('rlist');if(!box)return;box.innerHTML='';var cats={},count=0;
  RHYTHMS.forEach(function(r){if(q&&!rhythmMatches(r,q))return;cats[r.cat]=cats[r.cat]||[];cats[r.cat].push(r);count++});
  Object.keys(cats).forEach(function(c){var h=document.createElement('div');h.className='cat';h.textContent=c;box.appendChild(h);
    cats[c].forEach(function(r){var b=document.createElement('button');if(r.id===cur.id)b.className='on';b.innerHTML='<span>'+r.name+'</span>';b.onclick=function(){select(r.id)};box.appendChild(b)})});
  if(count===0){var n=document.createElement('div');n.className='nores';n.textContent='No topic matches \u201C'+q+'\u201D. Try an abbreviation — AF, MI, WPW, BBB — or a partial word like \u201Cflutter\u201D or \u201Cblock\u201D.';box.appendChild(n);}
  var rcEl=document.getElementById('rcount');if(rcEl)rcEl.textContent=count+' rhythms';
}
document.getElementById('search').addEventListener('input',renderList);
var leadBar=document.getElementById('leadBar'), leadBtns={};
LEADKEYS.forEach(function(k){var b=document.createElement('button');b.textContent=k;b.className=(k.charAt(0)==='V')?'chest':'limb';leadBtns[k]=b;if(k===lead)b.className='on';b.onclick=function(){lead=k;captured=null;traceBuf=[];traceBufNSR=[]; /* clear the trace buffer: the new lead must never display samples generated for the previous lead */leadBar.querySelectorAll('button').forEach(function(x){x.classList.remove('on')});b.classList.add('on');document.getElementById('leadNote').innerHTML='<b>'+LEADS[k].n+'</b> — '+LEADS[k].d;markTlCells();drawBeat();if(!playing)drawScrolling()};leadBar.appendChild(b)});
document.getElementById('leadNote').innerHTML='<b>'+LEADS[lead].n+'</b> — '+LEADS[lead].d;
document.getElementById('torsoDots').innerHTML='Selected lead: <b id="torsoLead">II</b> — limb leads form Einthoven\u2019s triangle (RA–LA–LL); chest leads V1 → V6 sweep across the precordium from right sternum to mid-axillary line.';

function select(id){cur=byId[id];traceBuf=[];traceBufNSR=[];captured=null;anatSel=null;calA=.24;calB=.35;var aiBox=document.getElementById('anatInfo');if(aiBox){aiBox.className='anatinfo';aiBox.innerHTML='';}document.querySelectorAll('.anatbar button').forEach(function(b){b.classList.remove('on')});var mpR=document.getElementById('mpRhythm');if(mpR)mpR.textContent=cur.name;var mpRes=document.getElementById('mpResult');if(mpRes)mpRes.innerHTML='';renderList();
  document.getElementById('nowTitle').textContent=cur.name;
  document.getElementById('nowSub').innerHTML='<span class="tag">'+cur.cat+'</span><span class="tag">Lead '+lead+'</span>';
  document.getElementById('torsoLead').textContent=lead;
  var rrMsV=Math.round(rrBase(cur)*1000), qtMsV=(cur.P.flat||cur.P.vf||cur.P.tors)?null:(cur.P.qt||null), qtcV=qtMsV?qtcCalc(qtMsV,rrMsV):null;
  var V=[['Rate',cur.rate,'Rate'],['P wave',cur.p,'P wave'],['PR interval',cur.pr,'PR'],['QRS width',cur.qrs,'QRS'],['QT interval',qtMsV?(qtMsV+' ms'):'—','QT'],['R–R interval',rrMsV+' ms','R–R'],['QTc ('+qtcName()+')',qtcV?(qtcV+' ms'):cur.qtc,'QT']];
  document.getElementById('vitals').innerHTML=V.map(function(v){return '<div class="vital'+(cur.abn===v[2]?' abn':'')+(String(v[1]).length>20?' long':'')+'"><span>'+v[0]+'</span><b>'+v[1]+'</b></div>'}).join('');
  document.getElementById('facts').innerHTML='<ul>'+cur.look.map(function(x){return '<li>'+x+'</li>'}).join('')+'</ul>';
  document.getElementById('whyTxt').textContent=cur.why;
  var lc=document.getElementById('lvhCalc'); if(lc){ if(cur.P.lv){ var sMin=1e9,rMax=-1e9; for(var sm=-200;sm<=300;sm+=4){ var vv1=beatV(cur,'V1',sm/1000); if(vv1<sMin)sMin=vv1; var vv5=beatV(cur,'V5',sm/1000); if(vv5>rMax)rMax=vv5; } var sMm=Math.round(-sMin*10), rMm=Math.round(rMax*10), sumMm=sMm+rMm; lc.hidden=false; lc.innerHTML='<b>Sokolow–Lyon voltage (measured on this trace):</b> S(V1) '+sMm+' mm + R(V5) '+rMm+' mm = <b>'+sumMm+' mm</b> — '+(sumMm>35?'exceeds the 35 mm criterion for LVH.':'below the 35 mm Sokolow–Lyon threshold on this example.'); } else lc.hidden=true; }
  var kp=document.getElementById('keyPoints');if(kp)kp.innerHTML='<ul><li><b>Rate:</b> '+cur.rate+' &nbsp;·&nbsp; <b>PR:</b> '+cur.pr+' &nbsp;·&nbsp; <b>QRS:</b> '+cur.qrs+' &nbsp;·&nbsp; <b>QTc:</b> '+cur.qtc+'</li><li><b>Marker to spot:</b> '+(cur.abn?cur.abn+' — highlighted in red on the trace and in the tables':'None — this is a normal trace')+'</li><li><b>Category:</b> '+cur.cat+'</li></ul>';
  var tn=document.getElementById('topicName');if(tn)tn.textContent=cur.name;
  document.getElementById('trapTxt').textContent=cur.trap;
  document.getElementById('heartExplain').textContent=cur.why;
  var rows=[['P wave',cur.p,'P wave'],['PR interval',cur.pr,'PR'],['PR segment','From end of P to start of QRS — isoelectric normally; depressed in pericarditis','PR'],['QRS duration',cur.qrs,'QRS'],['Q / R / S','Q = first negative, R = first positive, S = negative after R','QRS'],['ST segment',cur.P.stTerr?'Territorial ST shift — see trace':(cur.P.st?'Shifted — see trace':'Isoelectric'),'ST'],['J point','Junction of QRS end and ST start — where ST deviation is measured','J point'],['T wave','Ventricular repolarisation — peaked in ↑K, inverted in ischaemia/Wellens','T wave'],['U wave',cur.P.uAmp?'Present — prominent (hypokalaemia)':'Not normally visible','U wave'],['QT / QTc',cur.qtc,'QT'],['R–R interval',Math.round(rrBase(cur)*1000)+' ms','R–R']];
  document.getElementById('factTable').innerHTML='<tr><th>Feature</th><th>This rhythm</th></tr>'+rows.map(function(r){return '<tr'+(cur.abn===r[2]?' class="abn"':'')+'><td>'+r[0]+'</td><td>'+r[1]+'</td></tr>'}).join('');
  document.getElementById('measureTable').innerHTML='<tr><th>Marker</th><th>Measurement</th><th>Normal</th></tr>'+
   [['P wave',cur.p,'<120 ms, <2.5 mm'],['PR interval',cur.pr,'120–200 ms'],['QRS duration',cur.qrs,'<120 ms'],['QTc',cur.qtc,'<450 ms (M) / <470 ms (F)'],['R–R interval',Math.round(rrBase(cur)*1000)+' ms','600–1000 ms'],['ST deviation (this lead)',((leadMod(cur,lead).st||0)).toFixed(1)+' mm','0 mm (±1)'],['Abnormal marker highlighted',cur.abn||'None — normal trace','—']].map(function(r){return '<tr'+(cur.abn&&r[0].indexOf(cur.abn)>=0?' class="abn"':'')+'><td>'+r[0]+'</td><td>'+r[1]+'</td><td>'+r[2]+'</td></tr>'}).join('');
  document.getElementById('compareNote').innerHTML='<b>QRS difference:</b> Normal QRS is '+byId.nsr.qrs+' wide; '+cur.name+' QRS is '+cur.qrs+'. '+(cur.abn==='QRS'?'The widened / abnormal QRS is the key abnormality here — compare the bottom trace\u2019s QRS width and T direction with the narrow normal complex above.':'Morphology is broadly similar — the difference in this rhythm lies in '+(cur.abn||'rate/rhythm')+'.');
  var es=document.getElementById('ecgSummary');if(es)es.textContent='Now showing: '+cur.name+'. Rate '+cur.rate+'. P wave: '+cur.p+'. PR interval: '+cur.pr+'. QRS: '+cur.qrs+'. QTc: '+cur.qtc+'. Key signs: '+cur.look.join('; ');
  var ftn=document.getElementById('frozenTopicName');if(ftn)ftn.textContent=cur.name;
  var fnote=document.getElementById('freezeNote');
  if(fnote){
    if(cur.P.vf||cur.P.flat||cur.P.tors){
      fnote.innerHTML='<b>Frozen beat — '+cur.name+'</b> · Lead '+lead+'. This topic has no single organised beat: the diagram below shows this topic\u2019s own waveform, so there are no P wave, QRS, PR or QT measurements to label — and none are invented for it. The calipers still work on the trace.';
    } else {
      fnote.innerHTML='<b>Frozen beat — '+cur.name+'</b> · Lead '+lead+'. Drawn from this topic\u2019s own waveform, with this topic\u2019s own measurements: <b>R\u2013R '+Math.round(rrBase(cur)*1000)+' ms</b> · <b>QRS '+cur.qrs+'</b> · <b>PR '+cur.pr+'</b> · <b>QTc '+cur.qtc+'</b>.';
    }
  }
  drawBeat();refreshBookmark();
}
document.getElementById('btnPlay').onclick=function(){playing=!playing;this.textContent=playing?'⏸ Pause':'▶ Play';if(!playing)lastTs=null};
document.getElementById('speed').onchange=function(){speed=parseFloat(this.value)};
var qfEl=document.getElementById('qtcFormula'); if(qfEl)qfEl.onchange=function(){QTC_MODE=this.value; select(cur.id); drawBeat();};
document.getElementById('paper').onchange=function(){paper=parseInt(this.value);document.getElementById('calNote').textContent=paper===50?'At 50 mm/s: 1 small square = 1 mm = 20 ms · 1 large square = 5 mm = 100 ms. Time intervals halve on screen — the trace runs twice as wide.':'At 25 mm/s: 1 small square = 1 mm = 40 ms · 1 large square = 5 mm = 200 ms.';drawBeat();if(!playing)drawScrolling()};
document.getElementById('btnCompare').onclick=function(){compare=!compare;document.getElementById('compareWrap').classList.toggle('show',compare);this.classList.toggle('on',compare)};
document.getElementById('btnFreeze').onclick=function(){playing=false;document.getElementById('btnPlay').textContent='▶ Play';var ok=captureBeat();
  document.getElementById('freezeNote').innerHTML=ok?'<b style="color:var(--good)">Captured live:</b> this is the actual beat that was on the monitor in lead '+lead+' — captured from the scrolling trace, baseline wander included. Drag the calipers across it.':'Showing a representative beat for this rhythm — press ▶ Play for a few seconds, then Freeze, to capture the actual beat off the monitor.';
  drawBeat();document.getElementById('ecgBeat').scrollIntoView({behavior:'smooth',block:'center'})};
['mkWaves','mkIntervals','mkSeg','mkCal'].forEach(function(id){document.getElementById(id).addEventListener('change',drawBeat)});

/* ============ BOOK CASES & PRACTICE ECGs ============ */
/* Every case and every practice ECG carries its OWN dataset (built with the same
   R() shape as a library rhythm but never loaded from the library): its own rate,
   intervals, axis, lead-specific morphology and ST/T/Q-wave pattern — and, where
   the story evolves, a serial sequence of datasets with a timeline. */
var BOOKCASES=[
{ch:'Chapter 2 · Case 1',t:'A routine visit, a high reading',ecg:R('case1','Case 1 ECG — Normal tracing','Case',1,'74 /min','Present, upright in II, one before every QRS','160 ms','90 ms','410 ms',['Normal sinus rhythm — normal rate, axis, intervals and voltages','No LVH voltage criteria met, no strain pattern'],'A normal resting ECG from a woman with newly found severe hypertension.','Expecting the ECG to date hypertension — it cannot; only hypertrophy changes would have suggested chronicity, and most hypertensive patients have none.','',mk({})),s:'A 53-year-old woman comes in for a routine check-up — her first contact with a doctor in more than 20 years. Apart from the odd headache she feels perfectly well, yet her blood pressure reads 170/110 mm Hg. Can the ECG tell you whether this hypertension is new, or has been there for years?',a:['Her ECG is essentially normal — and that is not surprising: most patients with hypertension have normal ECGs.','Had it shown LVH, with or without repolarisation abnormalities, that would have been evidence the hypertension was long-standing.','An echocardiogram could exclude hypertrophy, but treatment of her blood pressure should not wait for it.']},
{ch:'Chapter 2 · Case 2',t:'Collapse at mile twenty',ecg:R('case2','Case 2 ECG — Hypertrophic Cardiomyopathy','Case',4,'74 /min','Present','165 ms','100 ms','425 ms',['LVH voltages with strain in the tall-R leads','Deep, narrow Q waves in inferior and lateral leads (septal hypertrophy)','Left axis deviation'],'Massive disorganised septal and LV hypertrophy generating huge voltages, septal Q waves and repolarisation change.','Reading the deep Q waves as infarction — they are narrow, and the patient is young with LVH voltages everywhere.','QRS',mk({hcm:1,rAmp:1.8,lv:1,axis:-40})),s:'At the 20-mile mark of a marathon, a 23-year-old runner goes pale, grabs at his chest and falls to the ground with no pulse. Another runner starts CPR and brings him back. The tracing below was recorded on the way to hospital — what made him collapse?',a:['Hypertrophic cardiomyopathy — an important cause of sudden cardiac death in young people (about 1 in 500 people is affected; more than half of cases are familial).','The ECG clues: LVH voltages, repolarisation abnormalities in the leads with the tallest R waves, and deep narrow Q waves in the inferior and lateral leads from the hypertrophied septum.','Death comes from outflow obstruction, impaired filling of the stiff ventricle, or a ventricular arrhythmia. Survivors of sudden death are considered for an implantable defibrillator, and strenuous competitive exercise is avoided.']},
{ch:'Chapter 3 · Case 3',t:'A party, then a collapse',ecg:R('case3','Case 3 ECG — AVNRT at ~200/min','Case',3,'200 /min','Retrograde — buried at the end of each QRS','— (P inside QRS)','92 ms','350 ms',['Very fast, regular, narrow-complex tachycardia at ~200/min','No visible preceding P wave — look for the tiny retrograde deflection just after each QRS','Abrupt onset at a party: alcohol, caffeine, excitement'],'Dual AV-nodal pathways forming a small re-entry circuit inside the AV node, triggered by stimulants and excitement.','Calling it sinus tachycardia — sinus tach warms up gradually and shows a P before every QRS; this started abruptly and the P is retrograde.','Rate',mk({pAmp:0,retro:1,avnrt:1,qrsW:92})),s:'During a party — with alcohol, coffee and excitement all in the mix — a young woman collapses without warning. She is still breathing, and her pulse is fast and regular at roughly 200/min. What has happened to her, and what can be done there and then?',a:['AV nodal reentrant tachycardia — the classic triggers (alcohol, caffeine, excitement) can set it off in a completely normal heart, and at 200/min it can cause syncope.','First try the modified Valsalva manoeuvre — the preferred initial vagal manoeuvre for a suitable, stable patient. Carotid sinus massage is not a routine first step: it requires appropriate clinical assessment and precautions (age, carotid disease, stroke risk) before it is even considered. In hospital, adenosine blocks the AV node and breaks the circuit.','Syncope from a tachyarrhythmia needs follow-up: labs (electrolytes, thyroid), a baseline ECG, imaging/stress testing for structural disease, and an ambulatory monitor.']},
{ch:'Chapter 3 · Case 4',t:'A faint and a fluttering chest',ecg:R('case4','Case 4 ECG — AF terminating into a pause, then escape beats','Case',3,'AF ~110/min · pause · escape ~33/min','Absent during AF — no P waves at all','— (no PR in AF)','90 ms in AF · 150 ms escape beats','—',['Watch the rhythm strip run: irregularly irregular narrow beats with a fibrillatory baseline (AF)…','…then the AF stops and a long pause stretches out with no beat at all…','…then slow, wide escape beats rescue the heart at ~33/min before AF resumes'],'A diseased sinus node: tachyarrhythmias (AF) alternate with failure of impulse formation — when AF terminates, the sinus node takes seconds to recover, and only a ventricular escape rhythm prevents asystole.','Loading ordinary AF for this case misses the whole diagnosis — the pause and the escape beats ARE the case.','P wave',mk({tachyBrady:1,pAmp:0,fib:1,qrsW:150})),s:'An elderly man tells you he fainted yesterday and has been feeling an odd fluttering in his chest. His ECG shows atrial fibrillation — and then, while you watch, the AF stops, a long pause stretches out, slow wide escape beats take over at about 33/min, and AF starts again. What single diagnosis ties all of this together?',a:['Sick sinus syndrome (tachy-brady syndrome): alternating supraventricular tachyarrhythmias such as AF with bradycardia and long pauses when they terminate.','His faint occurred during such a pause — the sinus node took over 4 seconds to fire again, and ventricular escape beats rescued him.','It reflects serious conduction-system disease and is one of the leading reasons for pacemaker insertion — the pacemaker is the safety net that lets the tachyarrhythmias be treated safely.']},
{ch:'Chapter 3 · Case 5',t:'Two QT-prolonging drugs, one twisting rhythm',ecg:R('case5','Case 5 ECG — Torsades de Pointes','Case',3,'210 /min','Not discernible','—','Varies','QT long before onset',['QRS complexes twist around the baseline — a spindle pattern','Set up by a long QT: two QT-prolonging drugs stacked together','A PVC falling on the T wave is the classic trigger'],'Early after-depolarisations in a drug-lengthened QT produce twisting polymorphic VT.','Giving amiodarone or another QT-prolonger — magnesium first, stop the culprits, correct potassium.','QT',mk({pAmp:0,tors:1,qt:560})),s:'A man taking a long-term antipsychotic that prolongs the QT is admitted septic and hypotensive, and is given an intravenous antibiotic that also prolongs the QT. His monitor first shows bigeminy — narrow junctional beats alternating with wide PVCs — then a PVC lands on the T wave and triggers a twisting ventricular tachycardia. What is it, and what set it up?',a:['Torsades de pointes — polymorphic VT whose QRS complexes spiral around the baseline, triggered here by a PVC falling on a vulnerable, prolonged QT.','The substrate was drug-stacked QT prolongation: his chronic antipsychotic plus the new antibiotic, on top of sepsis. His QT measured well over half the cardiac cycle (normally about 40%).','Treatment: stop the culprit drugs, give IV magnesium, correct potassium, and overdrive pace (or use isoprenaline) to shorten the QT — he was successfully treated with urgent temporary pacing.']},
{ch:'Chapter 4 · Case 6',t:'Found collapsed in a lift',ecg:R('case6','Case 6 ECG — Sinus tachycardia + 1st-degree AV block + RBBB','Case',2,'108 /min','Present, 1:1','240 ms (prolonged)','145 ms','415 ms',['Sinus tachycardia — a P before every QRS at 108/min','PR prolonged at 240 ms on every conducted beat','RBBB pattern — rSR′ in V1, wide slurred S in V6 — all three findings together'],'Slowed AV-nodal conduction plus a blocked right bundle, in a patient whose collapse this tracing cannot explain.','Loading RBBB alone for this case loses two of the three findings the story names. None of the three — alone or combined — causes abrupt collapse with a slow post-event recovery.','PR',mk({pr:240,rbbb:1,qrsW:145})),s:'A hospital volunteer is discovered collapsed in a lift — breathing, with a strong pulse and mild tachycardia, but confused, disoriented and incontinent. Her rhythm strip shows sinus tachycardia together with 1st-degree AV block and RBBB. Does anything on that strip account for her collapse?',a:['No. Nothing here — no bradycardia, no ventricular arrhythmia, no advanced block — can account for a collapse.','Syncope from low cardiac output (heart-block syncope) is typically abrupt with rapid, complete recovery. Her prolonged disorientation afterwards is instead typical of the postictal state after a seizure.','Monitoring showed no significant arrhythmia; brain imaging revealed a (benign) meningioma — the likely cause of a seizure. Lesson: not every collapse is cardiac, and the ECG also earns its keep by what it excludes.']},
{ch:'Chapter 4 · Case 7',t:'Spikes marching to their own drum',ecg:R('case7','Case 7 ECG — Pacing spikes WITHOUT capture','Case',3,'52 /min (own rhythm) · spikes at 60/min','Present — the patient\u2019s own sinus P waves','170 ms (own beats)','90 ms (own beats)','420 ms',['Sharp pacing spikes march across the trace at exactly 60/min…','…bearing NO relation to the P waves or QRS complexes — no QRS follows any spike','The heart is being run entirely by its own slow sinus rhythm'],'The pacemaker lead fires on schedule but fails to depolarise the myocardium — failure to capture (lead displacement, threshold rise, battery or circuit failure).','Loading a normally paced rhythm here teaches the opposite lesson: in a working device every spike is followed by a wide QRS. Compare the two traces.','QRS',mk({spikeNC:1,pr:170})),s:'A high-powered executive with exertional breathlessness insists you “just run an ECG”. The 12-lead shows no acute ischaemia — but in V1, pacemaker spikes march across the trace bearing no relation whatsoever to the P waves and QRS complexes. What do you see, infer, and do?',a:['Failure to capture: the pacemaker fires, but its spikes do not depolarise the heart. Load the paced rhythm in the library and compare — in a working device every spike is followed by a wide QRS.','You can infer a cardiac history that required the device (he had high-degree AV block and a prior MI — neither volunteered).','Because his rate and rhythm are otherwise maintained, the breathlessness may be unrelated to the capture failure — but the device needs urgent interrogation, and he needs the full history and examination he tried to skip.']},
{ch:'Chapter 4 · Case 8',t:'A PR interval that quietly lengthens',ecg:R('case8','Case 8 ECG — RBBB with a NEWLY prolonged PR (280 ms)','Case',2,'64 /min','Present, 1:1','280 ms (newly prolonged)','145 ms','420 ms',['RBBB pattern — rSR′ in V1, wide S in V6','PR now 280 ms — a year ago, with the same RBBB, it was normal','The NEW finding is the interval change, not the bundle pattern'],'Infection around a prosthetic aortic valve extending into the adjacent conduction tissue — a perivalvular abscess stretching the PR interval day by day.','Loading 1st-degree AV block alone loses the RBBB; loading RBBB alone loses the interval change. The case is the combination — and the comparison with the old ECG.','PR',mk({rbbb:1,pr:280,qrsW:145})),s:'A 60-year-old woman with a prosthetic aortic valve comes in with fever, chills and dysuria. You hear new stenotic and regurgitant murmurs, and her ECG shows RBBB with a normal PR interval — no different from a year earlier. Blood cultures are sent and she is admitted with suspected endocarditis. A day later the PR has lengthened: new 1st-degree AV block. Why does that one change alter everything?',a:['The aortic valve sits immediately beside the bundle of His. In endocarditis, new PR prolongation signals the infection extending into the conduction tissue — a perivalvular abscess forming.','A finding that is benign almost everywhere else is, in this setting, a poor prognostic sign mandating aggressive intervention — in her case, urgent surgical valve replacement.','Lesson: always compare with the old ECG, and interpret every interval in its clinical context.']},
{ch:'Chapter 5 · Case 9',t:'Nearly sent home as food poisoning',ecg:R('case9','Case 9 ECG — WPW pattern after conversion','Case',3,'78 /min','Present, followed by delta wave','100 ms (short)','115 ms','400 ms',['Short PR interval <120 ms','Delta wave — slurred upstroke of QRS','Wide-ish QRS; the substrate for AV reciprocating tachycardia'],'An accessory pathway bypasses the AV-node delay, pre-exciting the ventricles; the tachycardia circuit runs down one route and back up the other.','Never give AV blockers (adenosine, verapamil, digoxin) in pre-excited AF — it can precipitate VF. (Adenosine was correct here: the attack was AVRT with a normal resting pattern between attacks.)','PR',mk({pr:100,delta:1,qrsW:115})),s:'Over dinner, a young man turns light-headed and nauseated and is almost discharged with a label of “food poisoning” — until a nurse checks his pulse and finds it extremely fast and regular. Intravenous adenosine ends the tachycardia immediately, and the strip recorded afterwards shows the pattern below. What was going on?',a:['He has WPW: after conversion, the resting ECG shows the short PR interval, delta wave and widened QRS of preexcitation.','The attack was AV reciprocating tachycardia — a circuit using the AV node one way and the accessory pathway the other. Adenosine, a potent AV-node blocker with a half-life under 10 seconds, breaks exactly that circuit.','Most patients have infrequent episodes, so chronic drug therapy is not automatically started after a first attack — but ablation is the definitive option. And the first rule of medicine: always take the vital signs.']},
{ch:'Chapter 6 · Case 10',t:'An infarct followed hour by hour',stages:[
{label:'ECG 1 · On arrival — ST elevation, no Q waves yet',ecg:R('case10a','Case 10 · ECG 1 — Acute anterior STEMI, early','Case',3,'88 /min','Present','160 ms','95 ms','400 ms',['ST elevation in V2–V5 — territorial, convex','NO Q waves yet — myocardium is still salvageable','Reciprocal ST depression in II, III, aVF'],'Acute LAD occlusion caught early: the injury pattern of STEMI, strongly associated with an acutely occluded artery.','A static “anterior STEMI” label is not this case — the case is the evolution. Load ECG 2 and ECG 3 in order.','ST',mk({stTerr:'ant'}))},
{label:'ECG 2 · Hours later — new anterior Q waves',ecg:R('case10b','Case 10 · ECG 2 — Evolved anterior MI with Q waves','Case',3,'84 /min','Present','160 ms','98 ms','410 ms',['Deep, wide Q waves now across V1–V4 — necrotic muscle is electrically silent','R waves in the anterior leads are much smaller than on ECG 1','ST elevation settling; T waves inverting as the infarct evolves'],'Completed anterior infarction: the Q-wave criteria (≥40 ms and/or ≥25% of the R, in contiguous leads) are now met across the anterior territory.','Q waves here are new — the comparison with ECG 1 is what proves evolution.','ST',mk({stTerr:'ant',qwave:1,qTerr:'ant'}))},
{label:'ECG 3 · Later — lateral extension + complete heart block',ecg:R('case10c','Case 10 · ECG 3 — Extension + complete heart block','Case',4,'35 /min (ventricular escape)','Present, marching through independently','Varies — no relation P to QRS','140 ms (ventricular escape)','430 ms',['The infarct has extended: Q waves and ST/T change now in the lateral leads (I, aVL, V5–V6) as well','P waves march through at their own rate, unrelated to the QRS — complete heart block','Slow wide ventricular escape at ~35/min — a pacemaker is needed'],'A large evolving infarct damaging the conduction system below the AV node.','Do not read this as “anterior STEMI” — by ECG 3 the tracing shows an evolved, extended infarct with a major conduction complication.','PR',mk({stTerr:'antlat',qwave:1,qTerr:'antlat',chb:1,pr:0,qrsW:140,rAmp:.9}))}
],s:'A 62-year-old is woken by breathlessness and severe chest pressure radiating to her jaw and left arm, unrelieved by three nitroglycerin tablets. Her ECG shows ST elevation in V2–V5 without Q waves. Follow her course: what happens next?',a:['An acute anterior STEMI, caught early — elevated ST with no Q waves yet means myocardium is still salvageable, and reperfusion (thrombolysis or angioplasty) is the priority; a recent haemorrhagic stroke ruled out thrombolysis for her.','In the CCU, serial ECGs told the whole story: a run of three PVCs (a warning in acute infarction), then new anterior Q waves as the infarct evolved (ECG 2), then new lateral ST elevation as it extended, then complete heart block at ~35/min needing a pacemaker (ECG 3).','She survived but developed heart failure from the large infarct — a typical course showing why the ECG is central to diagnosing and managing MI at every stage.']},
{ch:'Chapter 6 · Case 11',t:'The infarction that never happened',ecg:R('case11','Case 11 ECG — False QS in V1–V2 from high electrode placement','Case',2,'72 /min','Present, upright in II, one before every QRS','160 ms','90 ms','410 ms',['A QS complex in V1 and V2 — the supposed mark of an old anterior infarct…','…but V3–V6 progress completely normally, and every other lead is normal','The patient has never had a moment of chest pain'],'Electrodes V1 and V2 placed too high on the chest make initial depolarisation appear to move away from them, manufacturing a QS complex.','Diagnosing infarction from this trace — repeat the ECG with careful placement first: on the repeat, a small R followed by a deep S replaces the “Q wave”.','QRS',mk({highV12:1})),s:'Before elective gallbladder surgery, a fit 45-year-old man has a preoperative ECG. The chest leads seem to show a QS complex in V2 — the mark of an old anterior infarction? Yet he has never had a moment of chest pain in his life. What is your next step, before you order any workup?',a:['Repeat the ECG — carefully, yourself. On the repeat, the “Q wave” vanishes: a small R followed by a deep S, a normal complex.','Electrodes V1 and V2 had been placed too high on the chest, a common error that makes initial depolarisation appear to move away from the electrodes and manufactures Q waves.','In less careful hands this artefact could have delayed his surgery and triggered stress testing or even catheterisation. He had his operation and went back to work.']},
{ch:'Chapter 7 · Case 12',t:'Chest pain from outside the coronaries',stages:[
{label:'ECG 1 · On arrival — atrial fibrillation',ecg:R('case12a','Case 12 · ECG 1 — AF on arrival','Case',1,'110 /min (irregular)','Absent — chaotic fibrillatory baseline','— (no true PR)','90 ms','400 ms',['Irregularly irregular QRS complexes, no P waves — AF','Blood pressure 90/40 — this is not a stable tracing','Chest pain persists after rate control — keep looking'],'Chaotic atrial activity with an irregular ventricular response — the presenting rhythm, not the final diagnosis.','Stopping at the rhythm: converting the AF did not fix the pain, because the rhythm was never the disease. Load ECG 2.','P wave',mk({fib:1,pAmp:0}))},
{label:'ECG 2 · After conversion — sinus rhythm, RV strain, S1Q3T3',ecg:R('case12b','Case 12 · ECG 2 — Sinus rhythm with RV strain + S1Q3T3','Case',3,'100 /min','Tall, peaked (right atrial strain)','155 ms','95 ms','400 ms',['Back in sinus rhythm at ~100/min — but the pain and breathlessness persist','RV strain: dominant R in V1 with T inversion in V1–V3','S1Q3T3: deep S in lead I, Q wave with inverted T in lead III'],'A large pulmonary embolus suddenly pressure-loading the right ventricle.','These findings are suggestive, never conclusive — the job of this ECG is to raise PE so the right test (CT) follows. A coronary pattern it is not.','Rate',mk({rv:1,s1q3:1,pAmp:.3,st:-0.8}))}
],s:'A 25-year-old student arrives clutching his chest: blood pressure 90/40, an irregular pulse, and a rhythm strip showing AF. He is converted back to sinus rhythm at about 100/min, yet the severe chest pain and breathlessness persist, and the team is reaching for the cath lab on the assumption of an acute coronary syndrome. You insist on a proper 12-lead first — what does it show?',a:['Not a coronary pattern — instead: right ventricular hypertrophy with repolarisation abnormalities, and a deep S in lead I with a deep Q in III: the S1Q3T3 pattern of an acute pulmonary embolus.','These findings are suggestive, never conclusive — the job is to raise the possibility so the right test follows. CT confirmed a pulmonary embolism; he was anticoagulated and recovered.','A family history of venous thrombosis and an inherited protein S deficiency explained why a 25-year-old threw a clot.']},
{ch:'Chapter 7 · Case 13',t:'Two everyday medicines, one dangerous potassium',ecg:R('case13','Case 13 ECG — Severe hyperkalaemia: no P, very wide QRS, QRS–T merging','Case',3,'70 /min','Absent — no P waves to be seen','— (no P, no PR)','260 ms (very wide)','— (QRS and T merged)',['NO P waves anywhere','QRS very wide — and running straight into the T wave, so QRS and T can no longer be separated','This is a pre-arrest hyperkalaemic pattern, not merely “peaked T waves”'],'Extreme hyperkalaemia abolishing atrial activity and slowing ventricular conduction until depolarisation and repolarisation merge.','Treating this as ordinary peaked-T hyperkalaemia understates it — and remember the ECG identifies dangerous cardiac effects but cannot quantify the potassium: send the bloods and treat on the ECG while you wait.','T wave',mk({sineK:1,pAmp:0,qrsW:260})),s:'A woman attends a routine follow-up after treatment for a kidney infection with a commonly used antibiotic; she also takes an ACE inhibitor for her blood pressure. Her augmented limb leads look alarming — very wide QRS complexes, no P waves to be seen, and the QRS and T apparently running into each other. What is happening?',a:['Severe hyperkalaemia. Both her antibiotic and her ACE inhibitor can raise potassium; together they can raise it to life-threatening levels.','The ECG is the emergency here — wide QRS, absent P waves and merging QRS–T complexes are pre-arrest hyperkalaemic changes. ECG findings like these identify dangerous cardiac effects and demand immediate treatment, but they cannot reliably quantify the serum potassium and never replace laboratory measurement — send the bloods, and treat on the ECG while you wait for them.','She was sent straight to the emergency department, treated aggressively, monitored until her ECG normalised, and discharged on different antibiotic and blood-pressure medicines.']}
];
var PRACTICE=[
{n:1,ecg:R('prac1','Practice 1 — Sinus tachycardia with left axis deviation','Practice',1,'118 /min','Present, one before every QRS','150 ms','88 ms','360 ms',['Sinus P before every QRS at 118/min — sinus tachycardia','Axis: QRS positive in I, negative in II and aVF — left axis deviation (watch lead II: the projection model now draws it)'],'The SA node driving fast, with the mean QRS vector pointing left and superiorly.','Calling any fast rhythm with P waves “just sinus tach” and stopping — the axis is a second, independent finding.','Axis',mk({axis:-55})),a:'Sinus tachycardia — with left axis deviation as well. Every QRS has a P wave in front of it; the rhythm is sinus in origin, simply running fast. Check the axis on the trace: positive in I, negative in aVF — that is genuine left axis deviation, drawn by the vector model, not just asserted.'},
{n:2,ecg:R('prac2','Practice 2 — Evolved anterolateral MI with deep Q waves','Practice',3,'104 /min','Present','160 ms','98 ms','410 ms',['Deep, wide Q waves across the anterior AND lateral leads — V2–V6, I and aVL','R waves in those leads are small where the Q waves are deep','Mild residual ST elevation with T-wave inversion — an evolved, not hyperacute, infarct'],'Completed anterolateral infarction: necrotic muscle is electrically silent across two territories.','Deep Q waves must meet the criteria — at least 40 ms wide and/or at least 25% of the R depth, in two contiguous leads. Here they do, in two territories.','QRS',mk({stTerr:'antlat',qwave:1,qTerr:'antlat'})),a:'Sinus tachycardia with an evolved anterolateral myocardial infarction — deep anterior Q waves with significant lateral Q waves as well, exactly as drawn on this tracing: the anterior STEMI model alone never generated these Q waves, which is why this practice ECG has its own dataset.'},
{n:3,ecg:R('prac3','Practice 3 — Left bundle branch block','Practice',2,'76 /min','Present, normal','170 ms','160 ms','430 ms',['QRS 160 ms, broad and notched in V5–V6','QS/rS in V1 with an upright discordant T','No septal q waves laterally'],'The left bundle is blocked; the LV is activated late from the RV.','Use Sgarbossa criteria to find MI inside LBBB — ordinary ST rules do not apply.','QRS',mk({lbbb:1,qrsW:160,rAmp:1.1,tAmp:.3})),a:'Left bundle branch block — the QRS complexes are wide and notched in V5 and V6, with ST depression and T-wave inversion in those same leads.'},
{n:4,ecg:R('prac4','Practice 4 — AV-sequential paced rhythm','Practice',3,'70 /min (paced)','Present — preceded by an atrial pacing spike','170 ms (paced AV delay)','170 ms','440 ms',['A small spike immediately before each P wave — atrial pacing','A second spike immediately before each wide QRS — ventricular pacing','Two spikes per cycle = AV-sequential (dual-chamber) pacing, with capture'],'A dual-chamber device pacing the atrium then the ventricle in sequence.','One spike per beat would be single-chamber pacing — count the spikes per cycle before naming the device.','QRS',mk({spike:1,dualSpike:1,pr:170,qrsW:170,lbbb:1,tAmp:.3})),a:'An AV-sequential paced rhythm — look carefully: there are TWO spikes per cycle. A small atrial spike precedes each P wave (visible in II, III, aVF, V1, V2), and a ventricular spike precedes each wide QRS: the device paces the atrium, senses/triggers, then paces the ventricle.'},
{n:5,ecg:R('prac5','Practice 5 — Evolved inferior infarction','Practice',3,'72 /min','Present','165 ms','95 ms','410 ms',['Deep Q waves in III and aVF (and II) — the inferior territory','T waves inverted inferiorly — an evolved infarct, not a hyperacute one','No ST elevation remains'],'Completed inferior infarction with pathological Q waves.','A Q in III alone can be normal — here the Q waves are deep and wide across the whole inferior territory (II, III, aVF).','QRS',mk({qwave:1,qTerr:'inf'})),a:'An evolved inferior infarct — deep Q waves in leads III and aVF (with II involved) mark the inferior territory, with inferior T-wave inversion showing the infarct is established rather than hyperacute.'},
{n:6,ecg:R('prac6','Practice 6 — Right bundle branch block','Practice',1,'74 /min','Present, normal','165 ms','150 ms','415 ms',['QRS 150 ms with rSR′ (“rabbit ears”) in V1','Wide slurred S in I and V6'],'The right bundle is blocked, so the RV is activated late and slowly from the left.','rSR′ with a QRS under 120 ms would be incomplete RBBB — measure the width.','QRS',mk({rbbb:1,qrsW:150})),a:'Right bundle branch block — markedly widened QRS complexes with classic rabbit-ear complexes in V1.'},
{n:7,ecg:R('prac7','Practice 7 — AVNRT at 188/min','Practice',3,'188 /min','Retrograde — a small deflection just after each QRS','— (P inside/just after QRS)','92 ms','355 ms',['Very fast, regular, narrow-complex tachycardia','No P before the QRS — the retrograde P sits just AFTER it (clearest in III)'],'Dual AV-nodal pathways forming a re-entry circuit in the AV node.','A small P BEFORE the QRS would argue against typical AVNRT — here the sequence is QRS first, retrograde P after.','P wave',mk({pAmp:0,retro:1,avnrt:1,qrsW:92})),a:'AV nodal reentrant tachycardia — a very fast, regular rhythm with narrow QRS complexes; look closely at lead III and you can just pick out the retrograde P waves — sitting immediately AFTER each QRS, which is where this tracing actually draws them.'},
{n:8,ecg:R('prac8','Practice 8 — Atrial fibrillation','Practice',1,'96 /min (irregular)','Absent — chaotic fibrillatory baseline','— (no true PR)','90 ms','400 ms',['Irregularly irregular QRS complexes','No discernible P waves','Mean rate ~96/min — count the strip, the R–R intervals vary around it'],'Multiple chaotic atrial wavelets with irregular AV conduction.','There is no PR interval to measure in AF — any exercise or table giving AF a PR of 160 ms is inventing it.','P wave',mk({fib:1,pAmp:0})),a:'Atrial fibrillation — the rhythm is irregularly irregular, the QRS complexes are narrow, and there are no P waves.'},
{n:9,ecg:R('prac9','Practice 9 — Arm-electrode reversal','Practice',2,'72 /min','Inverted in lead I','160 ms','90 ms','410 ms',['Lead I completely inverted; aVR positive','Chest leads V1–V6 progress completely normally'],'Swapped right-arm and left-arm electrodes mirror the limb leads while the chest leads stay true.','Dextrocardia also inverts lead I — but it reverses precordial progression too. Normal chest leads = check the electrodes.','P wave',mk({rev:1})),a:'The electrodes are the problem — right arm and left arm were swapped. The clues are a tall R in aVR and a deep S in lead I, while the chest leads progress completely normally (which dextrocardia would not). Always check the electrodes.'},
{n:10,ecg:R('prac10','Practice 10 — Widespread ST elevation','Practice',3,'88 /min','Present','160 ms','95 ms','400 ms',['Dramatic ST elevation in essentially EVERY lead — limb and precordial alike','No single territory, and no reciprocal pattern','A global injury pattern — compare it with Practice 2 and 19, which are territorial'],'Diffuse epicardial injury across the whole heart rather than one occluded territory.','This tracing is deliberately NOT the anterior STEMI model: territorial elevation with reciprocals (Practices 2 and 19) is a different picture from elevation everywhere.','ST',mk({diffuseST:1})),a:'An evolving infarct process affecting the whole heart — dramatic ST-segment elevation everywhere you look, in limb and chest leads alike, with no single territory and no reciprocal pattern. (In practice, diffuse elevation also forces pericarditis and other global causes into the differential — the point here is the distribution.)'},
{n:11,ecg:R('prac11','Practice 11 — Atrial flutter 2:1','Practice',2,'150 /min','Sawtooth flutter waves, atrial rate ~300','— (2 flutter waves per QRS)','90 ms','390 ms',['Sawtooth baseline, best in II, III, aVF and V1','Ventricular rate exactly 150/min'],'A macro-re-entrant right atrial circuit at ~300/min with 2:1 AV conduction.','Any regular narrow tachycardia at exactly 150 — think flutter with a hidden flutter wave.','P wave',mk({saw:1,pAmp:0,conduction:2})),a:'Atrial flutter — the unmistakable sawtooth baseline is what gives it away.'},
{n:12,ecg:R('prac12','Practice 12 — Left ventricular hypertrophy','Practice',2,'74 /min','May show LAE','165 ms','100 ms','420 ms',['Tall R waves — S(V1) + R(V5/V6) exceeds 35 mm on this tracing','Strain: ST depression with T inversion in I, aVL, V5–V6 — the leads with the tallest R'],'A thickened LV generating genuinely larger voltages in the precordial and lateral leads, with secondary repolarisation change.','Voltage alone over-diagnoses LVH in the young and thin — the strain pattern is what makes it clinically significant here.','QRS',mk({lv:1,rAmp:1.9})),a:'Left ventricular hypertrophy — this tracing meets several voltage criteria simultaneously, and the lateral strain pattern is drawn on the leads with the tallest R waves.'},
{n:13,ecg:R('prac13','Practice 13 — WPW pattern','Practice',3,'78 /min','Present, followed by delta wave','100 ms (short)','115 ms','400 ms',['Short PR <120 ms','Delta wave — slurred QRS upstroke'],'An accessory pathway bypassing the AV-node delay.','Pattern vs syndrome: asymptomatic with this ECG = pattern; with documented tachycardia = syndrome.','PR',mk({pr:100,delta:1,qrsW:115})),a:'WPW pattern — delta waves together with a short PR interval.'},
{n:14,ecg:R('prac14','Practice 14 — Extreme sinus bradycardia, 32/min','Practice',1,'32 /min','Present, normal, 1:1','175 ms','92 ms','440 ms',['Sinus rhythm at only 32/min — every P still followed by a narrow QRS','Recorded during sleep in a patient with sleep apnoea'],'Profound nocturnal vagal slowing with hypoxaemia in obstructive sleep apnoea.','Not heart block: the P-to-QRS relationship is a perfect 1:1 — count the rate before naming a block.','Rate',mk({})),a:'Extreme bradycardia caused by hypoxaemia in a patient with sleep apnoea — a rhythm strip recorded during sleep. Note the rate on this tracing really is ~32/min, and every P is still conducted 1:1.'},
{n:15,ecg:R('prac15','Practice 15 — AF with rapid ventricular response','Practice',1,'148 /min (irregular)','Absent — fibrillatory baseline (hard to see at this rate)','— (no true PR)','90 ms','390 ms',['Irregularly irregular at a mean rate of ~148/min','No P waves — the irregularity is the clue when the baseline is hard to see'],'Chaotic atrial activity conducted rapidly and irregularly.','Regular at 150 would suggest flutter — this strip is irregular, and the R–R intervals vary around the fast mean rate.','P wave',mk({fib:1,pAmp:0})),a:'Atrial fibrillation with a rapid ventricular response — the fibrillating baseline is hard to see, but the rhythm is clearly irregularly irregular, at a genuinely rapid mean rate.'},
{n:16,ecg:R('prac16','Practice 16 — Ventricular tachycardia','Practice',2,'170 /min','Dissociated (independent)','—','180 ms','—',['Regular wide-complex tachycardia at 170/min','AV dissociation may be visible on a long strip'],'A stable re-entry circuit in scarred ventricle.','The standing rule: a regular wide-complex tachycardia is VT until you can prove otherwise.','QRS',mk({pAmp:0,qrsW:180,rAmp:1.15,tAmp:-.4})),a:'Ventricular tachycardia — remember the standing rule: a regular wide-complex tachycardia is VT until you can prove otherwise.'},
{n:17,ecg:R('prac17','Practice 17 — Complete heart block','Practice',1,'40 /min','Present, marching through independently','Varies — no relation P to QRS','140 ms','430 ms',['Atria and ventricles beat independently','Atrial rate faster than the slow regular ventricular escape'],'No atrial impulse reaches the ventricles; a ventricular escape rhythm takes over.','Ask the deciding question: what relationship do the P waves bear to the QRS complexes? None.','PR',mk({chb:1,pr:0,qrsW:140,rAmp:.9})),a:'Third-degree (complete) heart block — ask what relationship the P waves bear to the QRS complexes: there is none.'},
{n:18,ecg:R('prac18','Practice 18 — 2:1 AV block','Practice',2,'48 /min (atrial 96)','Present; alternate P not conducted','180 ms (conducted beats)','120 ms','415 ms',['Every second P wave is not followed by a QRS','Ventricular rate exactly half the atrial rate'],'Alternate atrial impulses fail to conduct.','Two P waves for each QRS — the P-to-QRS relationship decides it.','PR',mk({block21:1,pr:180,qrsW:120})),a:'2:1 AV block — once again it is the P-to-QRS relationship that decides it: two P waves for each QRS complex.'},
{n:19,ecg:R('prac19','Practice 19 — STEMI with V1, V2 and aVR elevation','Practice',3,'86 /min','Present','160 ms','95 ms','400 ms',['ST elevation in V1, V2 AND aVR','Reciprocal ST depression in the inferior leads and aVL','A localised, territorial pattern — not elevation everywhere'],'An occlusion pattern centred on the septal/anterior territory with aVR involvement.','Compare Practice 10: elevation everywhere with no reciprocals is a different picture. Here the reciprocals in II, III, aVF and aVL are drawn on the trace.','ST',mk({stTerr:'avr'})),a:'A STEMI — normal sinus rhythm, but ST elevation in V1, V2 and aVR with reciprocal changes in the inferior leads and aVL, all present on this tracing itself (its own dataset — not the anterior STEMI model reused).'},
{n:20,ecg:R('prac20','Practice 20 — Sinus arrhythmia (a normal ECG)','Practice',2,'68 /min (varies)','Present, normal, 1:1','160 ms','90 ms','410 ms',['R–R varies phasically — watch the spacing breathe on the strip','P morphology and PR stay constant; exactly one P for every QRS'],'Respiratory variation in vagal tone.','Irregular does not mean AF: here P waves are present, identical, and married to every QRS.','R–R',mk({sarr:1})),a:'A normal ECG — yes, the rhythm is irregular, but there is exactly one P wave for every QRS complex: this is sinus arrhythmia.'},
{n:21,ecg:R('prac21','Practice 21 — Pericarditis with a PAC','Practice',3,'96 /min','Present — and one early, abnormally shaped P′','150 ms','90 ms','395 ms',['Widespread concave ST elevation with PR depression — pericarditis','One beat comes early, preceded by an abnormal P′ and followed by a pause — a genuine PAC, drawn on this tracing'],'Pericardial inflammation producing diffuse injury current, with an irritable atrial focus firing early.','The bonus finding is real this time: the early beat has its own abnormal P wave and a resetting pause — not just a normal beat shifted earlier.','ST',mk({st:1.2,prDep:1,ectopic:'pac'})),a:'Acute pericarditis — widespread ST elevation, but without the convex upward bowing you would expect in STEMI. Bonus finding: one beat genuinely comes early with an abnormal premature P wave and a pause after it — a PAC, present on this tracing.'},
{n:22,ecg:R('prac22','Practice 22 — Brugada pattern (type 1)','Practice',4,'70 /min','Present','170 ms','118 ms','400 ms',['Coved ST elevation ≥2 mm in V1–V2 with inverted T','RBBB-like pattern but no wide S in V6'],'Sodium-channel dysfunction in the RV outflow tract.','Only the type 1 (coved) pattern is diagnostic — saddleback is not.','ST',mk({brug:1,qrsW:118})),a:'Brugada pattern — a right bundle branch-type pattern with ST-segment elevation, most obvious in lead V2.'}
];
function loadDataset(d){select(d);window.scrollTo({top:0,behavior:'smooth'})}
function renderCards(list,boxId,isPractice){
  var box=document.getElementById(boxId); if(!box)return; box.innerHTML='';
  list.forEach(function(c){
    var card=document.createElement('div'); card.className='casecard';
    var head=isPractice?('<span class="chtag">Practice ECG '+c.n+' of 22</span><h3>Diagnose ECG '+c.n+'</h3><p style="margin:4px 0">Load this ECG, run the 9-Step Method, and commit to a diagnosis before revealing the answer.</p>')
      :('<span class="chtag">'+c.ch+'</span><h3>'+c.t+'</h3><p style="margin:4px 0">'+c.s+'</p>');
    var loadHtml='';
    if(c.stages){ loadHtml=c.stages.map(function(st,i){return '<button data-stage="'+i+'">▶ '+st.label+'</button>'}).join('')+'<p class="small" style="margin:6px 0 0">Serial ECGs — load them in order and watch the tracing change with the story.</p>'; }
    else loadHtml='<button data-act="load">▶ Load this ECG in the viewer</button>';
    var chkHtml=isPractice?'<div class="checklist"><b>Interpretation checklist — the answer stays locked until you have worked through every step:</b><ul><li>1 · Rate, and rhythm regularity</li><li>2 · P waves — present? one before every QRS? what is the P-to-QRS relationship?</li><li>3 · PR, QRS and QT measured with the calipers on the frozen beat</li><li>4 · Axis from leads I and aVF</li><li>5 · ST segment and T waves, lead by lead</li><li>6 · Territories — which leads change together, and where are the reciprocals?</li></ul><button data-act="chk">✓ I have completed the checklist</button></div>':'';
    card.innerHTML=head+loadHtml+chkHtml+'<button data-act="ans"'+(isPractice?' disabled':'')+'>Reveal '+(isPractice?'answer':'discussion')+'</button><div class="ans"></div>';
    var ans=card.querySelector('.ans');
    ans.innerHTML=isPractice?('<p style="margin:2px 0">'+c.a+'</p>'):('<ul style="margin:2px 0 2px 16px">'+c.a.map(function(x){return '<li>'+x+'</li>'}).join('')+'</ul>');
    var loadB=card.querySelector('[data-act="load"]'); if(loadB)loadB.onclick=function(){loadDataset(c.ecg)};
    card.querySelectorAll('[data-stage]').forEach(function(b){b.onclick=function(){loadDataset(c.stages[+b.getAttribute('data-stage')].ecg)}});
    var ab=card.querySelector('[data-act="ans"]');
    var chkB=card.querySelector('[data-act="chk"]');
    if(chkB)chkB.onclick=function(){ab.disabled=false;chkB.classList.add('on');chkB.textContent='✓ Checklist complete — answer unlocked'};
    ab.onclick=function(){var show=!ans.classList.contains('show');ans.classList.toggle('show',show);ab.classList.toggle('on',show);ab.textContent=(show?'Hide ':'Reveal ')+(isPractice?'answer':'discussion');if(isPractice&&show){practiceDone[c.n]=1;updateProgress()}};
    box.appendChild(card);
  });
}
renderCards(BOOKCASES,'caseList',false);
renderCards(PRACTICE,'practiceList',true);

/* ============ QUIZ ============ */
var quizPool=[],qi=0,qScore=0,qTimerInt=null,qAnswered=false;
var VIGNETTES={nsr:'Healthy 24-year-old, routine ECG before sports.',sbrady:'Fit marathon runner, resting ECG, no symptoms.',stach:'Febrile, dehydrated patient with sepsis.',afib:'78-year-old with palpitations; pulse feels irregularly irregular.',aflut2:'Regular narrow tachycardia at exactly 150/min.',avb1:'Asymptomatic; ECG done for a drug review on a beta-blocker.',mobitz1:'Grouped beating with a pause; PR stretches before the pause.',mobitz2:'Syncope; constant PR, then a beat suddenly vanishes.',chb:'Bradycardic, hypotensive; P waves march through at 75 while ventricles crawl at 40.',rbbb:'Incidental finding; listen for the "rabbit ears" in V1.',lbbb:'Wide QRS, broad notched R laterally, deep S/QS in V1.',vtmono:'Post-MI patient, regular wide tachycardia at 170, hypotensive.',vfib:'Collapsed, pulseless; monitor shows a chaotic squiggle.',asystole:'Collapsed, pulseless; monitor is essentially flat.',hyperk:'Dialysis patient who missed sessions; T waves look tented.',hypok:'Vomiting for days; U waves are prominent.',stemiant:'Crushing central chest pain; ST elevation V1–V4.',stemiinf:'Chest pain with nausea; elevation in II, III, aVF, III > II.',pericard:'Sharp positional chest pain, worse lying flat; diffuse saddle ST elevation.',brugada:'Young man after a febrile illness and a faint; coved ST in V1–V2.',longqt:'Teenager who faints while swimming; QTc 560 ms.',paced:'Device check: a spike precedes every wide QRS.',torsades:'On a QT-prolonging drug; the QRS twists around the baseline.',wellens:'Pain-free after chest pain yesterday; deep T inversion V2–V3.',hypok2:''};
function startQuiz(){var pool=RHYTHMS.slice();quizPool=pool.slice().sort(function(){return Math.random()-.5}).slice(0,8);qi=0;qScore=0;nextQ()}
function nextQ(){clearInterval(qTimerInt);document.getElementById('qTimer').textContent='';qAnswered=false;
 if(qi>=quizPool.length){if(quizBest===null||qScore>quizBest)quizBest=qScore;updateProgress();document.getElementById('quizBox').innerHTML='<p class="note"><b>Quiz finished.</b> Score: '+qScore+' / '+quizPool.length+'. '+(qScore>=quizPool.length*0.75?'Excellent work.':'Revisit the chapters above and try again.')+'</p>';document.getElementById('qScore').textContent='';return}
 var r=quizPool[qi];document.getElementById('qScore').textContent='Case '+(qi+1)+' / '+quizPool.length+' · Score '+qScore;
 /* distractors come from the same full library as the correct answer —
    learners are offered diagnoses from the whole library */
 var pool=RHYTHMS;
 var opts=[r].concat(pool.filter(function(x){return x.id!==r.id}).sort(function(){return Math.random()-.5}).slice(0,3)).sort(function(){return Math.random()-.5});
 document.getElementById('quizBox').innerHTML='<p><b>Case:</b> '+(VIGNETTES[r.id]||('Rate '+r.rate+', PR '+r.pr+', QRS '+r.qrs+'.'))+'</p><p class="small">Key data — Rate: '+r.rate+' · P: '+r.p+' · PR: '+r.pr+' · QRS: '+r.qrs+' · QTc: '+r.qtc+'</p>'+opts.map(function(o){return '<button class="quizopt" data-id="'+o.id+'">'+o.name+'</button>'}).join('')+'<div id="qExplain" aria-live="polite"></div>';
 function finish(pickedId,timedOut){
   if(qAnswered)return; qAnswered=true; /* the FIRST answer is final: lock everything before anything else happens */
   clearInterval(qTimerInt); document.getElementById('qTimer').textContent=''; /* timer cleared now, so it can never fire during the explanation and skip a question */
   var ok=pickedId===r.id; if(ok)qScore++;
   var picked=pickedId?byId[pickedId]:null;
   document.querySelectorAll('.quizopt').forEach(function(b){b.disabled=true;var bid=b.getAttribute('data-id');
     if(bid===r.id){b.classList.add('right');b.textContent='✓ Correct — '+b.textContent}
     else if(bid===pickedId){b.classList.add('wrong');b.textContent='✗ Incorrect — '+b.textContent}});
   document.getElementById('qScore').textContent='Case '+(qi+1)+' / '+quizPool.length+' · Score '+qScore+(ok?' · ✓ Correct':' · ✗ '+(timedOut?'Time up — ':'')+'Answer: '+r.name);
   var ex='<p class="note" style="margin-top:10px"><b>'+(ok?'✓ Correct — ':timedOut?'⏱ Time up — the answer was ':'✗ Not quite — ')+r.name+'.</b><br/><b>Why this diagnosis is correct:</b> '+r.why+'<br/><b>Decisive ECG findings:</b> '+r.look.join(' · ');
   if(picked&&!ok)ex+='<br/><b>Why not '+picked.name+':</b> its decisive pattern is — '+picked.look[0]+' — which is not what this case shows.';
   ex+='<br/><b>High-yield exam takeaway:</b> '+r.trap+'</p><div class="controls"><button id="qOpen">▶ Open '+r.name+' in the viewer (rhythm library)</button><button id="qNext">'+(qi>=quizPool.length-1?'See my result':'Next case →')+'</button></div>';
   document.getElementById('qExplain').innerHTML=ex;
   document.getElementById('qOpen').onclick=function(){select(r.id);window.scrollTo({top:0,behavior:'smooth'})};
   document.getElementById('qNext').onclick=function(){qi++;nextQ()};
 }
 document.querySelectorAll('.quizopt').forEach(function(b){b.onclick=function(){finish(b.getAttribute('data-id'),false)}});
 if(document.getElementById('qTimed').checked){var left=20;document.getElementById('qTimer').textContent='⏱ '+left+'s';qTimerInt=setInterval(function(){left--;document.getElementById('qTimer').textContent='⏱ '+left+'s';if(left<=0){finish(null,true)}},1000)}
}
document.getElementById('qStart').onclick=startQuiz;


/* ============ INTERACTIVE ECG ANATOMY ============ */
var ANAT={
P:{t:'P wave — atrial depolarisation',phys:'<b>Physiology:</b> the SA node fires and the impulse spreads cell-to-cell across both atria, which then contract and top up ventricular filling (the atrial kick contributes roughly a fifth of filling).',dur:'<b>Normal:</b> under 120 ms wide and under 2.5 mm (0.25 mV) tall in lead II; upright in II, inverted in aVR.',sig:'<b>Clinical significance:</b> tall and peaked suggests right atrial enlargement; wide and notched suggests left atrial enlargement; absent P waves with an irregularly irregular rhythm mean atrial fibrillation; an inverted P just before, inside or just after the QRS points to a junctional rhythm.'},
QRS:{t:'QRS complex — ventricular depolarisation',phys:'<b>Physiology:</b> after the AV-nodal delay the impulse races down the bundle of His, both bundle branches and the Purkinje network, so the ventricles depolarise almost simultaneously from apex to base and contract. Q is the first downward deflection, R the first upward one, S the downward deflection after R.',dur:'<b>Normal:</b> under 120 ms (3 small squares); small septal q waves are normal in the lateral leads.',sig:'<b>Clinical significance:</b> a wide QRS means slow cell-to-cell spread — bundle branch block, a ventricular rhythm, pacing, or hyperkalaemia. Tall voltages suggest ventricular hypertrophy; pathological Q waves mark completed infarction.'},
ST:{t:'ST segment — the plateau',phys:'<b>Physiology:</b> the segment between the end of depolarisation (the J point) and the start of repolarisation, while the ventricles sit in the plateau phase of the action potential, fully contracted. It is normally level with the TP baseline.',dur:'<b>Normal:</b> isoelectric, within about 1 mm of the baseline; deviation is measured at the J point against the TP segment.',sig:'<b>Clinical significance:</b> territorial elevation with reciprocal depression is STEMI until proven otherwise; diffuse concave elevation with PR depression suggests pericarditis; horizontal or downsloping depression suggests ischaemia, strain or digoxin effect.'},
T:{t:'T wave — ventricular repolarisation',phys:'<b>Physiology:</b> the ventricles reset electrically — repolarisation sweeping from epicardium back towards endocardium — which is why the T wave normally points the same way as the QRS. The QT interval (start of QRS to end of T) is the ventricles\u2019 total electrical systole.',dur:'<b>Normal:</b> upright in leads with a tall R wave; QTc under 450 ms in men and under 470 ms in women.',sig:'<b>Clinical significance:</b> tall, narrow, tented T waves are the earliest sign of hyperkalaemia; deep inversion suggests ischaemia, Wellens syndrome or strain; a prolonged QT (drugs, electrolytes, congenital) sets up torsades de pointes.'}};
function setAnatomy(key){anatSel=key;var box=document.getElementById('anatInfo');
  document.querySelectorAll('.anatbar button').forEach(function(b){b.classList.toggle('on',b.getAttribute('data-anat')===key)});
  if(!key||!ANAT[key]){box.className='anatinfo';box.innerHTML='';drawBeat();return}
  var a=ANAT[key];box.className='anatinfo show';box.innerHTML='<h3>'+a.t+'</h3><p>'+a.phys+'</p><p>'+a.dur+'</p><p>'+a.sig+'</p>';drawBeat()}
document.querySelectorAll('.anatbar button').forEach(function(b){b.onclick=function(){setAnatomy(anatSel===b.getAttribute('data-anat')?null:b.getAttribute('data-anat'))}});

/* ============ FULL 12-LEAD GRID ============ */
var tlCells={}, tlTimer=null;
(function(){var grid=document.getElementById('tlGrid');
  var ORDER12=['I','aVR','V1','V4','II','aVL','V2','V5','III','aVF','V3','V6']; /* standard 3x4 arrangement */
  ORDER12.forEach(function(k){var cell=document.createElement('button');cell.className='tlcell'+(k===lead?' on':'');cell.innerHTML='<span>'+k+'</span>';var cv=document.createElement('canvas');cv.height=92;cell.appendChild(cv);cell.onclick=function(){leadBtns[k].click();document.querySelector('main .panel').scrollIntoView({behavior:'smooth',block:'start'})};grid.appendChild(cell);tlCells[k]=cv;});
})();
function markTlCells(){Object.keys(tlCells).forEach(function(k){tlCells[k].parentNode.classList.toggle('on',k===lead)})}
function calibPulseV(frac){ /* 1 mV calibration pulse: 10 mm tall, 0.2 s wide, at the very start of the trace */
  return (frac>0.04&&frac<0.24)?1:0; }
function drawTwelve(){Object.keys(tlCells).forEach(function(k){var cv=tlCells[k];var s=setupCanvas(cv,92);drawGrid(s.ctx,s.w,s.h);
  var midY=56,scale=PXMM*10,pxPerSec=PXMM*paper,span=s.w/pxPerSec;
  s.ctx.strokeStyle=getCss('--trace');s.ctx.lineWidth=1.6;s.ctx.lineJoin='round';s.ctx.beginPath();
  for(var x=0;x<=s.w;x+=2){var t=simT-span+x/pxPerSec;var v=(x/pxPerSec<0.3)?calibPulseV(x/pxPerSec):(streamV(cur,k,t)+liveWander(t));var y=midY-v*scale;if(x===0)s.ctx.moveTo(x,y);else s.ctx.lineTo(x,y)}
  s.ctx.stroke();});
  var scv=document.getElementById('tlStripCv'); /* long lead II rhythm strip below the grid */
  if(scv){var ss=setupCanvas(scv,92);drawGrid(ss.ctx,ss.w,ss.h);
    var durSel=document.getElementById('tlDur'), dur=durSel?parseFloat(durSel.value):2.5;
    var midY2=56,scale2=PXMM*10,px2=ss.w/dur; /* the strip always shows exactly the chosen duration — 2.5 s or a full 10 seconds */
    ss.ctx.strokeStyle=getCss('--trace');ss.ctx.lineWidth=1.6;ss.ctx.lineJoin='round';ss.ctx.beginPath();
    for(var x2=0;x2<=ss.w;x2+=2){var tt2=simT-dur+x2/px2;var v2=(x2/px2<0.3)?calibPulseV(x2/px2):(streamV(cur,'II',tt2)+liveWander(tt2));var y2=midY2-v2*scale2;if(x2===0)ss.ctx.moveTo(x2,y2);else ss.ctx.lineTo(x2,y2)}
    ss.ctx.stroke();}
  var ci=document.getElementById('tlCalInfo'); if(ci)ci.textContent=paper+' mm/s · 10 mm/mV · 1 mV calibration = 10 mm · small square 1 mm = '+(paper===50?20:40)+' ms · large square 5 mm = '+(paper===50?100:200)+' ms';}
document.getElementById('btnTwelve').onclick=function(){var wrap=document.getElementById('tlWrap');var show=!wrap.classList.contains('show');wrap.classList.toggle('show',show);this.classList.toggle('on',show);
  if(show){drawTwelve();tlTimer=setInterval(drawTwelve,700)}else{clearInterval(tlTimer);tlTimer=null}};

/* ============ MEASUREMENT PRACTICE ============ */
/* Fiducial points measured from the waveform actually drawn in the frozen view
   (captured live samples when a beat is frozen): R = tallest positive peak;
   onsets/offsets = threshold crossings around it; P onset, T end and the next R
   are found the same way. Nothing here reads the rhythm's parameter table. */
function fiducials(){
  var P=beatParams(); if(P.flat||P.vf||P.tors) return null;
  function S(ms){var v=traceSample(ms);return (v===null||v===undefined)?0:v}
  var rFrom=P.spike?-5:-120, rPk=-1e9, rMs=0, ms, v;
  for(ms=rFrom;ms<=140;ms+=2){v=S(ms);if(v>rPk){rPk=v;rMs=ms}}
  var qrsW=P.qrsW||90, thr=Math.max(0.025*rPk,0.012), on, off, negQRS=false;
  if(rPk<0.15){ /* predominantly negative QRS in this lead (the rS complex of
       LAFB / bifascicular block in lead II, or any complex in aVR): there
       is no upright R to find. Anchor the complex on its deep nadir with
       the stated width, and flag it so the diagram labels the nadir as
       the S wave and does NOT plant an "R wave" dot in the middle of the
       S descent. If there is no deep deflection either, there is no
       measurable beat here — return null as before. */
    var nPk=1e9, nMs=0; for(ms=rFrom;ms<=140;ms+=2){v=S(ms); if(v<nPk){nPk=v;nMs=ms}}
    if(nPk>=-0.3) return null;
    negQRS=true; rMs=nMs; on=rMs-Math.round(qrsW*0.55); off=on+qrsW;
  }
  if(P.delta){ /* pre-excitation: the delta wave leaves the baseline with no
       isoelectric gap, so the QRS onset is the foot of the delta slur —
       anchored on the stated width, as a machine template match would do */
    on=rMs-Math.round(qrsW/2); off=on+qrsW;
  } else if(negQRS){ /* on/off already anchored on the nadir above */
  } else {
    /* onset: walk back from R until the trace has hugged the baseline for a
       sustained 12 ms — the brief zero-crossing between q and R (or R and S)
       must not be mistaken for the edge of the complex */
    on=rMs; var run=0, a;
    for(a=rMs;a>rMs-320;a-=2){ if(Math.abs(S(a))<thr){run+=2; if(run>=12){on=a+run;break}} else {run=0; on=a} }
    if(a<=rMs-320) on=rMs-320;
    /* offset (the J point): from the last QRS deflection, walk forward until
       the trace flattens onto the ST segment */
    var sN=rMs, sV=1e9, b;
    for(b=rMs;b<=rMs+qrsW;b+=2){var sv=S(b); if(sv<sV){sV=sv;sN=b}}
    var jFrom=(sV<-0.04? sN : rMs+18);
    off=jFrom; var firstFlat=null, flat=0;
    for(b=jFrom;b<rMs+340;b+=2){ var sl=Math.abs(S(b+10)-S(b-10))/20; if(sl<0.0035){ if(firstFlat===null)firstFlat=b; flat+=2; if(flat>=8){off=firstFlat; break} } else { flat=0; firstFlat=null; off=b } }
    if(off-on<30||Math.abs((off-on)-qrsW)>8){ on=rMs-Math.round(qrsW*0.45); off=on+qrsW; }
  }
  var res={rMs:rMs,rPk:rPk,qrsOn:on,qrsOff:off,pOn:null,pPk:null,tPk:null,tEnd:null,nextR:null,rNeg:negQRS};
  var pjF=leadProj({P:P,id:''},lead), pSign=(P.pAmp||0)*pjF.p;
  if(P.pAmp&&Math.abs(P.pAmp)>0.03){var pp=-1e9,pm=null,c,d;for(c=on-330;c<on-30;c+=2){v=pSign<0?-S(c):S(c);if(v>pp){pp=v;pm=c}}
    if(pm!=null&&pp>0.04){res.pPk=pm;var pt=pp*0.06;res.pOn=pm;for(d=pm;d>on-370;d-=2){res.pOn=d;if(Math.abs(S(d))<pt)break}
      if(P.pr>0&&Math.abs((on-res.pOn)-P.pr)>7)res.pOn=on-P.pr;}}
  var mF=leadMod(cur,lead), negT=((P.tAmp||0)*mF.tScale*pjF.t)<0, tp=-1e9, tm=null, e, f;
  var tLim=on+(P.qt||400)+60; /* the T search never runs into a U wave */
  for(e=off+40;e<Math.min(off+580,tLim);e+=3){v=negT?-S(e):S(e);if(v>tp){tp=v;tm=e}}
  if(tm!=null&&tp>0.05){res.tPk=tm;var tt2=tp*0.10;res.tEnd=tm;for(f=tm;f<tm+430;f+=3){res.tEnd=f;if((negT?-S(f):S(f))<tt2)break}
    if(Math.abs((res.tEnd-on)-(P.qt||400))>8)res.tEnd=on+(P.qt||400);}
  for(ms=rMs+280;ms<rMs+1750;ms+=3){v=S(ms);if(v>0.55*rPk&&v>=S(ms-3)&&v>S(ms+3)){res.nextR=ms;break}}
  if(!P.fib){var rrA=Math.round(rrBase(cur)*1000); if(res.nextR==null||Math.abs((res.nextR-rMs)-rrA)>0.3*rrA)res.nextR=rMs+rrA;}
  return res;
}
document.getElementById('mpCheck').onclick=function(){
  var res=document.getElementById('mpResult'), target=document.getElementById('mpTarget').value;
  var F=fiducials();
  if(!F){res.innerHTML='<p><span class="no">✗ Not measurable:</span> '+cur.name+' has no single organised beat to measure — there is no PR, QRS or QT to find on a chaotic or absent trace, and this exercise will not invent one. Use ↺ to load a measurable rhythm.</p>';return}
  var ref=null;
  if(target==='PR'){
    if(F.pOn==null){res.innerHTML='<p><span class="no">✗ PR is not measurable in '+cur.name+'</span> — there is no consistent P wave before the QRS, so there is no true PR interval (in AF, any quoted “PR” is invented). Measure the QRS, QT or an R–R instead.</p>';return}
    ref={s:F.pOn,e:F.qrsOn,n:'PR interval',sName:'the first deviation of the P wave from the baseline',eName:'the first deflection of the QRS complex'};
  } else if(target==='QRS'){ ref={s:F.qrsOn,e:F.qrsOff,n:'QRS duration',sName:'the very first deflection of the QRS, however small',eName:'the J point, where the QRS ends and the ST segment begins'};
  } else if(target==='QT'){
    if(F.tEnd==null){res.innerHTML='<p><span class="no">✗ QT is not measurable here</span> — no clear T-wave end can be found on this waveform. Try the QRS or an R–R.</p>';return}
    ref={s:F.qrsOn,e:F.tEnd,n:'QT interval',sName:'the onset of the QRS',eName:'the point where the T wave finally returns to the baseline'};
  } else {
    if(F.nextR==null){res.innerHTML='<p><span class="no">✗ No second R peak in view</span> — freeze the beat again or scroll the frozen strip so two consecutive R peaks are visible, then measure between them.</p>';return}
    ref={s:F.rMs,e:F.nextR,n:'R–R interval',sName:'the peak of the first R wave',eName:'the peak of the next R wave'};
  }
  var g=calGeom(), px=beatCv._pxPerMs||0.1, t0=beatCv._t0||-360;
  var msA=t0+calA*g.dw/px, msB=t0+calB*g.dw/px, lo=Math.min(msA,msB), hi=Math.max(msA,msB), span=hi-lo;
  var trueSpan=ref.e-ref.s, dS=Math.round(lo-ref.s), dE=Math.round(hi-ref.e);
  var okBoth=Math.abs(dS)<=25&&Math.abs(dE)<=25;
  var msg='<p>'+ref.n+': '+(okBoth?'<span class="ok">✓ Correct — your calipers measured '+Math.round(span)+' ms, and the waveform itself measures '+Math.round(trueSpan)+' ms.</span>':'<span class="no">✗ Your calipers measured '+Math.round(span)+' ms; measured directly from this waveform, the '+ref.n+' is '+Math.round(trueSpan)+' ms.</span>')+'</p>';
  if(!okBoth){
    if(Math.abs(dS)>25)msg+='<p>Your <b>left caliper</b> sat '+Math.abs(dS)+' ms '+(dS>0?'too late (too far right)':'too early (too far left)')+' — the true start is '+ref.sName+'.</p>';
    if(Math.abs(dE)>25)msg+='<p>Your <b>right caliper</b> sat '+Math.abs(dE)+' ms '+(dE>0?'too late (too far right)':'too early (too far left)')+' — the true end is '+ref.eName+'.</p>';
  }
  if(target==='RR'&&cur.P.fib)msg+='<p class="small">In AF every R–R interval is different — this check used the one pair of beats your calipers actually spanned, not a fixed “AF interval”.</p>';
  msg+='<p class="small">Measured on the frozen waveform at '+paper+' mm/s ('+(paper===50?'20':'40')+' ms per small square), from fiducial points detected on the trace itself.</p>';
  res.innerHTML=msg};
document.getElementById('mpReset').onclick=function(){document.getElementById('mpResult').innerHTML='';select(RHYTHMS[Math.floor(Math.random()*RHYTHMS.length)].id);document.querySelector('main .panel').scrollIntoView({behavior:'smooth',block:'start'})};

/* ============ EXAMINATION MODE ============ */
var exam=null, examHistory=[], examBest=null;
function drawExamStrip(r){var cv=document.getElementById('examCv');if(!cv)return;var s=setupCanvas(cv,120);drawGrid(s.ctx,s.w,s.h);
  var midY=70,scale=PXMM*10,pxPerSec=PXMM*25,span=s.w/pxPerSec; /* matches the 25 mm/s printed on the strip */
  s.ctx.strokeStyle=getCss('--trace');s.ctx.lineWidth=1.8;s.ctx.lineJoin='round';s.ctx.beginPath();
  for(var x=0;x<=s.w;x+=2){var t=4+x/pxPerSec;var v=streamV(r,'II',t)+liveWander(t);var y=midY-v*scale;if(x===0)s.ctx.moveTo(x,y);else s.ctx.lineTo(x,y)}
  s.ctx.stroke();s.ctx.fillStyle=getCss('--muted');s.ctx.font='11px Verdana';s.ctx.fillText('II · 25 mm/s · 10 mm/mV',8,15)}
function startExam(){exam={list:RHYTHMS.slice().sort(function(){return Math.random()-.5}).slice(0,10),i:0,score:0,log:[],timer:null};nextExam()}
function nextExam(){if(exam&&exam.timer)clearInterval(exam.timer);document.getElementById('exTimer').textContent='';
  if(!exam)return;
  if(exam.i>=exam.list.length){examHistory.push(exam.score);if(examBest===null||exam.score>examBest)examBest=exam.score;updateProgress();
    document.getElementById('exScore').textContent='Examination complete';
    document.getElementById('examBox').innerHTML='<p class="note"><b>Final score: '+exam.score+' / '+exam.list.length+' ('+Math.round(exam.score/exam.list.length*100)+'%).</b> '+(exam.score>=8?'Exam-ready performance.':exam.score>=5?'Solid — review the explanations below and go again.':'Keep working through the chapters, then re-sit.')+'</p>'+exam.log.map(function(L,j){return '<div class="casecard"><span class="chtag">Question '+(j+1)+' — '+(L.ok?'✓ correct':'✗ correct answer: '+L.name)+'</span><h3>'+L.name+'</h3><p style="margin:2px 0">'+L.why+'</p></div>'}).join('');
    renderExamHist();exam=null;return}
  var r=exam.list[exam.i];
  document.getElementById('exScore').textContent='Question '+(exam.i+1)+' / '+exam.list.length+' · Score '+exam.score;
  var opts=[r].concat(RHYTHMS.filter(function(x){return x.id!==r.id}).sort(function(){return Math.random()-.5}).slice(0,3)).sort(function(){return Math.random()-.5});
  document.getElementById('examBox').innerHTML='<p><b>Case:</b> '+(VIGNETTES[r.id]||'Read the strip and commit to a diagnosis.')+'</p><canvas class="ecg" id="examCv" height="120" aria-label="Examination rhythm strip, lead II"></canvas>'+opts.map(function(o){return '<button class="quizopt" data-id="'+o.id+'">'+o.name+'</button>'}).join('')+'<div id="exExplain"></div>';
  drawExamStrip(r);
  var left=30;document.getElementById('exTimer').textContent='⏱ '+left+'s';
  exam.timer=setInterval(function(){left--;document.getElementById('exTimer').textContent='⏱ '+left+'s';if(left<=0){clearInterval(exam.timer);answerExam(null,r)}},1000);
  document.querySelectorAll('#examBox .quizopt').forEach(function(b){b.onclick=function(){clearInterval(exam.timer);answerExam(b.getAttribute('data-id'),r)}})}
function answerExam(picked,r){var ok=picked===r.id;if(ok)exam.score++;
  exam.log.push({name:r.name,ok:ok,why:r.why+' Key signs: '+r.look[0]});
  document.querySelectorAll('#examBox .quizopt').forEach(function(b){b.disabled=true;if(b.getAttribute('data-id')===r.id)b.classList.add('right');else if(b.getAttribute('data-id')===picked)b.classList.add('wrong')});
  document.getElementById('exScore').textContent='Question '+(exam.i+1)+' / '+exam.list.length+' · Score '+exam.score;
  document.getElementById('exTimer').textContent='';
  document.getElementById('exExplain').innerHTML='<p class="note" style="margin-top:10px"><b>'+(ok?'✓ Correct — ':picked===null?'⏱ Time up — the answer was ':'✗ Not quite — ')+r.name+'.</b> '+r.why+'<br/><b>Key signs:</b> '+r.look.join(' · ')+'</p><div class="controls"><button id="exNext">'+(exam.i>=exam.list.length-1?'See my result':'Next question →')+'</button></div>';
  document.getElementById('exNext').onclick=function(){exam.i++;nextExam()}}
function renderExamHist(){document.getElementById('examHist').innerHTML=examHistory.length?('This session: '+examHistory.map(function(s,j){return 'Attempt '+(j+1)+' — '+s+'/10'}).join(' · ')+' · Best: '+examBest+'/10'):''}
document.getElementById('exStart').onclick=startExam;

/* ============ PROGRESS TRACKING (this session, in memory) ============ */
var viewedChapters={}, quizBest=null, practiceDone={}, bookmarks={};
try{var _sb=localStorage.getItem('ecgBookmarks');if(_sb)bookmarks=JSON.parse(_sb)||{};}catch(e){}
function updateProgress(){var n=Object.keys(viewedChapters).length;
  var pd=Object.keys(practiceDone).length, bm=Object.keys(bookmarks).length;
  var qtxt=quizBest!==null?('best '+quizBest+' / 8'):'';
  var _pt=document.getElementById('progTxt');if(_pt)_pt.textContent='Progress: '+n+' / 9 chapters viewed · Practice '+pd+' / 22 done'+(qtxt?' · Quiz: '+qtxt:'')+(examBest!==null?' · Exam best '+examBest+'/10':'')+(bm?' · ★ '+bm+' bookmarked':'')+' · bookmarks saved on this device';
  document.querySelectorAll('#chapNav a[data-ch]').forEach(function(a){a.classList.toggle('done',!!viewedChapters[a.getAttribute('data-ch')])})}
if('IntersectionObserver' in window){var io=new IntersectionObserver(function(entries){entries.forEach(function(en){if(en.isIntersecting&&en.target.id){viewedChapters[en.target.id]=1;updateProgress()}})},{rootMargin:'-30% 0px -55% 0px'});
  ['ch1','ch2','ch3','ch4','ch5','ch6','ch7','ch8','ch9'].forEach(function(id){var el=document.getElementById(id);if(el)io.observe(el)})}

window.addEventListener('resize',function(){drawBeat();if(!playing)drawScrolling();if(document.getElementById('tlWrap').classList.contains('show'))drawTwelve()});

/* ============ BOOKMARKS, KEYBOARD CALIPERS, BACKGROUND TABS ============ */
function refreshBookmark(){var b=document.getElementById('btnBookmark');if(!b)return;var on=!!bookmarks[cur.id];b.textContent=on?'★ Bookmarked as difficult':'☆ Bookmark difficult rhythm';b.classList.toggle('on',on)}
document.getElementById('btnBookmark').onclick=function(){if(bookmarks[cur.id])delete bookmarks[cur.id];else bookmarks[cur.id]=1;try{localStorage.setItem('ecgBookmarks',JSON.stringify(bookmarks));}catch(e){} refreshBookmark();updateProgress();if(window.renderBookmarkList)renderBookmarkList();};
var calSel='A';
beatCv.addEventListener('keydown',function(e){var step=e.shiftKey?0.02:0.004;
  if(e.key==='a'||e.key==='A'){calSel='A'}
  else if(e.key==='b'||e.key==='B'){calSel='B'}
  else if(e.key==='ArrowLeft'||e.key==='ArrowRight'){var d=(e.key==='ArrowRight'?step:-step);if(calSel==='A')calA=Math.max(0,Math.min(1,calA+d));else calB=Math.max(0,Math.min(1,calB+d));drawBeat();e.preventDefault()}});
document.addEventListener('visibilitychange',function(){lastTs=null}); /* returning from a background tab restarts the clock cleanly */
select('nsr'); renderList(); requestAnimationFrame(loop);
function setMode(m,save){
  if(m==='colour')m='light'; if(m!=='light'&&m!=='dark')m='light';
  document.documentElement.setAttribute('data-mode',m);
  document.querySelectorAll('[data-setmode]').forEach(function(b){b.setAttribute('aria-pressed', b.getAttribute('data-setmode')===m?'true':'false');});
  if(save!==false){try{localStorage.setItem('ecgMode',m);}catch(e){}}
  try{if(typeof drawBeat==='function')drawBeat(); if(typeof drawScrolling==='function')drawScrolling();}catch(e){}
}
document.querySelectorAll('[data-setmode]').forEach(function(b){b.addEventListener('click',function(){setMode(b.getAttribute('data-setmode'),true);});});
try{var _sm=localStorage.getItem('ecgMode'); if(_sm)setMode(_sm,false);}catch(e){}
function renderBookmarkList(){
  var box=document.getElementById('bookmarkList'); if(!box)return; box.innerHTML='';
  var ids=(typeof bookmarks!=='undefined')?Object.keys(bookmarks):[];
  if(!ids.length){box.innerHTML='<span class="nores">No bookmarks yet — open a rhythm above and tap \u2606 Bookmark difficult rhythm.</span>';return;}
  ids.forEach(function(id){var r=(typeof byId!=='undefined')?byId[id]:null; if(!r)return; var b=document.createElement('button'); b.textContent='\u2605 '+r.name; b.onclick=function(){select(id); var t=document.getElementById('nowTitle'); if(t)t.scrollIntoView({behavior:'smooth',block:'start'});}; box.appendChild(b);});
}
window.renderBookmarkList=renderBookmarkList;
function buildAZ(){
  var nav=document.getElementById('azNav'), list=document.getElementById('azList'); if(!nav||!list||typeof RHYTHMS==='undefined')return;
  var sorted=RHYTHMS.slice().sort(function(a,b){return a.name.localeCompare(b.name);});
  var letters={};
  sorted.forEach(function(r){var L=r.name.charAt(0).toUpperCase(); letters[L]=letters[L]||[]; letters[L].push(r);});
  Object.keys(letters).sort().forEach(function(L){
    var a=document.createElement('a'); a.href='#az-'+L; a.textContent=L; nav.appendChild(a);
    var h=document.createElement('div'); h.className='azletter'; h.id='az-'+L; h.textContent=L; list.appendChild(h);
    letters[L].forEach(function(r){var b=document.createElement('button'); b.innerHTML='<span>'+r.name+'</span><span class="lv">'+r.cat+'</span>'; b.onclick=function(){select(r.id); var t=document.getElementById('nowTitle'); if(t)t.scrollIntoView({behavior:'smooth',block:'start'});}; list.appendChild(b);});
  });
}
buildAZ(); renderBookmarkList();
/* ============ EXPERIMENT: start screen, universal search, flashcards ============ */
(function(){
"use strict";
var startView=document.getElementById('startView'), studyView=document.getElementById('studyView');
var input=document.getElementById('search'), sug=document.getElementById('suggest'),
    resBox=document.getElementById('searchResults'), goBtn=document.getElementById('searchGo');
var ready=false;
function refreshCanvases(){
  try{drawBeat();}catch(e){}
  try{if(!playing)drawScrolling();}catch(e){}
  var tw=document.getElementById('tlWrap');
  if(tw&&tw.classList.contains('show')){try{drawTwelve();}catch(e){}}
}
/* ----- detail-only display: opening anything shows ONLY that one item -----
   Every other block (bookmarks, chapters list, cases list, practice list,
   quiz, exam, flashcards, references, course index) stays in the background
   data/DOM for search, but is never displayed as a list or section. */
var layoutEl=studyView?studyView.querySelector('.layout'):null;
function detailBlocks(){
  var out=[];
  if(!studyView)return out;
  for(var i=0;i<studyView.children.length;i++){ var ch=studyView.children[i];
    if(ch.classList&&ch.classList.contains('backbar'))continue;
    out.push(ch);
  }
  return out;
}
function setDisp(el,disp){ if(el)el.style.display=disp; }
function resetCardFilters(){
  ['caseList','practiceList'].forEach(function(lid){
    var box=document.getElementById(lid); if(!box)return;
    for(var i=0;i<box.children.length;i++)box.children[i].style.display='';
  });
  ['bookcases','ch9'].forEach(function(sid){
    var sec=document.getElementById(sid); if(!sec)return;
    for(var i=0;i<sec.children.length;i++)sec.children[i].style.display='';
  });
}
function filterCards(listId,keepIdx){
  var box=document.getElementById(listId); if(!box)return;
  for(var i=0;i<box.children.length;i++)box.children[i].style.display=(keepIdx==null||i===keepIdx)?'':'none';
}
function showOnlySection(sec,keepChildId){
  if(!sec)return;
  for(var i=0;i<sec.children.length;i++){
    var ch=sec.children[i];
    ch.style.display=(!keepChildId||ch.id===keepChildId)?'':'none';
  }
}
function openStudy(scrollEl){
  if(!studyView)return;
  var hdr=document.querySelector('header.top'); if(hdr)hdr.style.display='none';
  if(studyView.classList.contains('view-collapsed')){ studyView.classList.remove('view-collapsed'); studyView.removeAttribute('aria-hidden'); if(startView){startView.classList.add('view-collapsed'); startView.setAttribute('aria-hidden','true');}
    requestAnimationFrame(refreshCanvases); setTimeout(refreshCanvases,150); }
  window.scrollTo({top:0,behavior:'auto'});
  setTimeout(function(){window.scrollTo({top:0,behavior:'auto'});},350);
}
/* Rhythm/topic detail: ECG trace viewer + the topic's own headed sections only. */
window.showRhythmDetail=function(){
  if(!studyView)return;
  resetCardFilters();
  detailBlocks().forEach(function(b){ setDisp(b,'none'); });
  setDisp(layoutEl,'');
  setDisp(document.getElementById('viewerPanel'),'');
  setDisp(document.getElementById('topicPanel'),'');
  setDisp(document.getElementById('markersPanel'),'');
  setDisp(document.getElementById('mpPanel'),'none');
  try{drawBeat();}catch(e){}
  openStudy(document.getElementById('viewerPanel'));
};
/* Single background item (one chapter, one case, one practice ECG): only it shows. */
window.showSingleDetail=function(targetId,cardListId,cardIdx){
  if(!studyView)return;
  resetCardFilters();
  var sec=document.getElementById(targetId); if(!sec)return;
  detailBlocks().forEach(function(b){ setDisp(b,'none'); });
  setDisp(sec,'');
  if(cardListId){ showOnlySection(sec,cardListId); filterCards(cardListId,cardIdx); }
  openStudy(sec);
};
window.enterStudy=function(targetId){
  if(!studyView)return;
  if(!targetId||targetId==='viewerPanel'||targetId==='topicPanel'){ showRhythmDetail(); return; }
  showSingleDetail(targetId,null,null);
};
window.goHome=function(){
  var hdr=document.querySelector('header.top'); if(hdr)hdr.style.display='';
  if(studyView){studyView.classList.add('view-collapsed'); studyView.setAttribute('aria-hidden','true');}
  if(startView){startView.classList.remove('view-collapsed'); startView.removeAttribute('aria-hidden');}
  window.scrollTo({top:0,behavior:'smooth'});
  if(input)setTimeout(function(){try{input.focus({preventScroll:true});}catch(e){}},380);
};
document.querySelectorAll('.studynav button, .backbar button').forEach(function(b){
  b.addEventListener('click',function(){
    var g=b.getAttribute('data-goto');
    if(g==='home')goHome(); else enterStudy(g);
  });
});
var _select=window.select;
if(typeof _select==='function'){
  window.select=function(id){ _select(id); if(ready)enterStudy('viewerPanel'); };
}
setTimeout(function(){ready=true;},0);

/* ---------- universal search ---------- */
function esc(s){return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');}
function synTerms(q){
  var terms=[q];
  if(typeof SYNONYMS!=='undefined'){
    Object.keys(SYNONYMS).forEach(function(k){
      if(q===k||q.split(/\s+/).indexOf(k)>=0){ terms=terms.concat(SYNONYMS[k]); }
    });
  }
  return terms;
}
function textMatch(hay,q){
  if(!hay)return false;
  hay=String(hay).toLowerCase();
  var terms=synTerms(q), i;
  for(i=0;i<terms.length;i++){ if(terms[i]&&hay.indexOf(terms[i])>=0)return true; }
  var words=q.split(/\s+/).filter(function(w){return w.length>0;});
  if(words.length>1&&words.every(function(w){return hay.indexOf(w)>=0;}))return true;
  return false;
}
function nameMatch(r,q){
  if(textMatch(r.name,q))return true;
  var terms=synTerms(q);
  for(var i=1;i<terms.length;i++){ if(r.name.toLowerCase().indexOf(terms[i])>=0)return true; }
  return false;
}
var TOOLS=[
 {t:'ECG Simulator \u2014 live viewer',s:'Watch any rhythm scroll live, change leads, pause, and compare with Normal Sinus Rhythm',k:'simulator live viewer monitor trace play pause leads compare normal sinus',id:'viewerPanel'},
 {t:'12-Lead Trainer',s:'All twelve leads drawn live from one shared electrical model',k:'12-lead twelve leads trainer grid precordial limb avr avl avf v1 v2 v3 v4 v5 v6',id:'viewerPanel',tool:'twelve'},
 {t:'The Beating Heart \u2014 conduction animation',s:'SA node to AV node to bundles, lighting up in time with the trace',k:'heart anatomy conduction sa node av node bundles animation chambers atria ventricles',id:'heartPanel',tool:'heart'}
];
function collect(q){
  /* Search returns ONLY plain topics (the rhythms / pathologies themselves).
     Cases, practice ECGs, chapters and tools stay in the background data
     but are never returned as search suggestions or results, and no
     category badge or label is attached to any result. */
  var named=[], found=[];
  if(typeof RHYTHMS!=='undefined'&&typeof rhythmMatches==='function'){
    RHYTHMS.forEach(function(r){
      if(rhythmMatches(r,q)){
        var e={kind:'rhythm',id:r.id,title:r.name,sub:((r.look&&r.look[0])||'')};
        if(nameMatch(r,q))named.push(e); else found.push(e);
      }
    });
  }
  var topics=named.concat(found);
  return {topics:topics,rhythms:topics,findings:[],chapters:[],cases:[],practice:[],tools:[]};
}
function activate(e){
  hideSug();
  if(!e)return;
  if(e.kind==='rhythm'){ select(e.id); return; }
  if(e.tool==='heart'){ goHome(); var hp=document.getElementById('heartPanel'); if(hp)setTimeout(function(){hp.scrollIntoView({behavior:'smooth',block:'center'});},120); return; }
  if(e.tool==='twelve'){ showRhythmDetail(); var w=document.getElementById('tlWrap'), b=document.getElementById('btnTwelve'); if(w&&b&&!w.classList.contains('show'))b.click(); return; }
  if(e.cardList){ showSingleDetail(e.id,e.cardList,e.cardIdx); return; }
  enterStudy(e.id);
}
var sugItems=[], sugActive=-1;
function hl(title,q){
  var lt=title.toLowerCase(), terms=synTerms(q), idx=-1, len=0;
  for(var i=0;i<terms.length;i++){ var j=lt.indexOf(terms[i]); if(j>=0&&(idx<0||j<idx)){idx=j;len=terms[i].length;} }
  if(idx<0)return esc(title);
  return esc(title.slice(0,idx))+'<mark>'+esc(title.slice(idx,idx+len))+'</mark>'+esc(title.slice(idx+len));
}
function showSug(){
  var q=(input.value||'').toLowerCase().trim();
  if(q.length<2&&!(typeof SYNONYMS!=='undefined'&&SYNONYMS[q])){ hideSug(); return; }
  var c; try{ c=collect(q); }catch(err){ hideSug(); return; }
  var list=(c.topics||[]).slice(0,12);
  sugItems=list; sugActive=-1;
  if(!list.length){ sug.innerHTML='<div class="nores">No matches for \u201C'+esc(q)+'\u201D. Try AF, MI, WPW, BBB, flutter or block.</div>'; sug.hidden=false; return; }
  sug.innerHTML=list.map(function(e,i){
    return '<button type="button" role="option" data-i="'+i+'"><span><span class="sg-main">'+hl(e.title,q)+'</span>'+(e.sub?'<span class="sg-sub">'+esc(e.sub)+'</span>':'')+'</span></button>';
  }).join('');
  sug.hidden=false;
}
function hideSug(){ if(sug)sug.hidden=true; sugActive=-1; }
if(sug){ sug.addEventListener('click',function(ev){ var b=ev.target&&ev.target.closest?ev.target.closest('button[data-i]'):null; if(b)activate(sugItems[+b.getAttribute('data-i')]); }); }
function revealResults(){
  if(!resBox)return;
  setTimeout(function(){ try{ resBox.scrollIntoView({behavior:'smooth',block:'nearest'}); }catch(e){} },80);
}
function runSearch(){
  var q=(input.value||'').toLowerCase().trim(); hideSug();
  if(!q){ resBox.innerHTML=''; return; }
  if(input)input.blur();
  var c;
  try{ c=collect(q); }
  catch(err){
    c={topics:[],rhythms:[],findings:[],chapters:[],cases:[],practice:[],tools:[]};
    if(typeof RHYTHMS!=='undefined'){ RHYTHMS.forEach(function(r){ if(r&&r.name&&r.name.toLowerCase().indexOf(q)>=0)c.topics.push({kind:'rhythm',id:r.id,title:r.name,sub:((r.look&&r.look[0])||'')}); }); }
  }
  var topics=c.topics||[];
  var total=topics.length;
  if(!total){ resBox.innerHTML='<p class="nores">No results for \u201C'+esc(q)+'\u201D. Try an abbreviation \u2014 AF, MI, WPW, BBB, CHB \u2014 or a partial word like \u201Cflutter\u201D, \u201Cblock\u201D or \u201Celevation\u201D.</p>'; revealResults(); return; }
  var items=[];
  var html='<p class="small" style="margin:12px 0 8px"><b>'+total+'</b> result'+(total===1?'':'s')+' for \u201C'+esc(q)+'\u201D \u2014 tap any result to open it.</p>';
  topics.forEach(function(e){ var idx=items.length; items.push(e);
    html+='<button type="button" class="sr-item" data-i="'+idx+'"><span><span class="sr-t">'+esc(e.title)+'</span>'+(e.sub?'<span class="sr-s">'+esc(e.sub)+'</span>':'')+'</span></button>'; });
  resBox.innerHTML=html;
  resBox.querySelectorAll('.sr-item').forEach(function(b){ b.addEventListener('click',function(){ activate(items[+b.getAttribute('data-i')]); }); });
  revealResults();
}
if(input){
  input.addEventListener('input',showSug);
  input.addEventListener('focus',showSug);
  input.addEventListener('keydown',function(ev){
    var btns=sug?sug.querySelectorAll('button[data-i]'):[];
    if(ev.key==='ArrowDown'||ev.key==='ArrowUp'){
      if(!sug||sug.hidden||!btns.length)return;
      ev.preventDefault();
      sugActive=(sugActive+(ev.key==='ArrowDown'?1:-1)+btns.length)%btns.length;
      btns.forEach(function(b,i){b.classList.toggle('active',i===sugActive);});
    } else if(ev.key==='Enter'){
      if(sug&&!sug.hidden&&sugActive>=0&&sugItems[sugActive]){ ev.preventDefault(); activate(sugItems[sugActive]); }
      else runSearch();
    } else if(ev.key==='Escape'){ hideSug(); }
  });
}
if(goBtn)goBtn.addEventListener('click',runSearch);
document.addEventListener('click',function(ev){
  if(sug&&!sug.hidden&&!(ev.target&&ev.target.closest&&ev.target.closest('.usearch-box')))hideSug();
});

/* ---------- flashcards (deck built from the existing 67 rhythms) ---------- */
var deck=[], di=0, flipped=false;
function buildDeck(shuffle){
  if(typeof RHYTHMS==='undefined')return;
  deck=RHYTHMS.map(function(r){return r.id;});
  if(shuffle){ for(var i=deck.length-1;i>0;i--){ var j=Math.floor(Math.random()*(i+1)); var tmp=deck[i]; deck[i]=deck[j]; deck[j]=tmp; } }
  di=0; showCard();
}
function showCard(){
  var front=document.getElementById('flashFront'), back=document.getElementById('flashBack'), cnt=document.getElementById('flashCount');
  if(!front||!back||!deck.length||typeof byId==='undefined')return;
  var r=byId[deck[di]]; if(!r)return;
  flipped=false; back.hidden=true; front.hidden=false;
  front.innerHTML='<div class="fc-name">'+esc(r.name)+'</div><div class="fc-cat">'+esc(r.cat)+' \u00b7 Rate '+esc(r.rate)+'</div><p style="font-family:Manrope,system-ui,sans-serif;font-size:13px;color:var(--muted);font-weight:700;margin-top:10px">Tap the card to reveal the ECG findings</p>';
  back.innerHTML='<div class="fc-cat" style="margin:0 0 4px">ECG findings \u2014 '+esc(r.name)+'</div><ul>'+r.look.map(function(x){return '<li>'+esc(x)+'</li>';}).join('')+'</ul><p>'+esc(r.why)+'</p>';
  if(cnt)cnt.textContent='Card '+(di+1)+' / '+deck.length;
}
function flipCard(){ var f=document.getElementById('flashFront'), b=document.getElementById('flashBack'); if(!f||!b)return; flipped=!flipped; f.hidden=flipped; b.hidden=!flipped; }
var fc=document.getElementById('flashCard');
if(fc){ fc.addEventListener('click',flipCard); fc.addEventListener('keydown',function(ev){ if(ev.key==='Enter'||ev.key===' '){ ev.preventDefault(); flipCard(); } }); }
var fb=document.getElementById('flashFlip'); if(fb)fb.addEventListener('click',flipCard);
var fn=document.getElementById('flashNext'); if(fn)fn.addEventListener('click',function(){ if(deck.length){ di=(di+1)%deck.length; showCard(); } });
var fs=document.getElementById('flashShuffle'); if(fs)fs.addEventListener('click',function(){ buildDeck(true); });
buildDeck(false);
})();
/* Single-icon Light/Dark toggle: one round button at the top; the moon shows in Light mode, the sun in Dark mode, and each tap switches. */
(function(){
  var btn=document.getElementById('modeToggle'); if(!btn)return;
  function sync(){
    var dark=document.documentElement.getAttribute('data-mode')==='dark';
    btn.setAttribute('aria-pressed',dark?'true':'false');
    btn.setAttribute('aria-label',dark?'Switch to light mode':'Switch to dark mode');
    btn.setAttribute('title',dark?'Switch to light mode':'Switch to dark mode');
  }
  btn.addEventListener('click',function(){
    var dark=document.documentElement.getAttribute('data-mode')==='dark';
    if(typeof setMode==='function')setMode(dark?'light':'dark',true);
    sync();
  });
  sync();
})();
