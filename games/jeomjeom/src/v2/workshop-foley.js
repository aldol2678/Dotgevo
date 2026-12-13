// Offline paper foley. Webb Audio voices keep the SFX sample small and add no calls or credits.
export class PaperFoley {
  unlock() {
    if (!this.ctx) {
      try { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); }
      catch { return; }
    }
    if (this.ctx.state==='suspended') this.ctx.resume().catch(()=>{});
  }

  play(kind) {
    this.unlock();
    if (!this.ctx) return;
    const c=this.ctx, duration=kind==='unfold'?.38:.095;
    const sample=c.createBuffer(1,Math.ceil(duration*c.sampleRate),c.sampleRate);
    const out=sample.getChannelData(0);
    let seed=3172, last=0;
    for(let i=0;i<out.length;i++) {
      seed ^= seed<<13; seed ^= seed>>>17; seed ^= seed<<5;
      const t=i/c.sampleRate, p=t/duration, white=(seed>>>0)/2147483648-1;
      last=last*.68+white*.32;
      const open=kind==='unfold' ? .68 + .24*Math.sin(67*t)+.08*Math.cos(130*t) : 1;
      const click=kind==='unfold' ? 0 : Math.sin(t*2*Math.PI*(760-200*p))*Math.exp(-p*9);
      out[i]=((white-last)*open*0.19+last*.12+click*.12)*Math.min(p*18,1)*(1-p)**1.6;
    }
    const src=c.createBufferSource();
    src.buffer=sample; src.connect(c.destination); src.start();
  }

  mark() { this.play('mark'); }
  unfold() { this.play('unfold'); }
}
