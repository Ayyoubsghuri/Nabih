import { useEffect, useRef, useState, type CSSProperties } from "react";
import { BrandMark } from "./Brand";

/** What the agent is doing: it sets how fast the light flows in the ball and how strongly it shines. */
export type OrbMode = "idle" | "listening" | "thinking" | "working" | "writing";

const VERTEX = "attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}";
const FRAGMENT = `precision highp float;
uniform vec2 r;uniform float t,e,l;uniform vec3 c0,c1,c2,c3,c4;
float h(vec2 p){p=fract(p*vec2(123.34,345.45));p+=dot(p,p+34.345);return fract(p.x*p.y);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*f*(f*(f*6.-15.)+10.);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
float s2(vec2 p){return n(p)*.68+n(p*2.03+7.1)*.32;}
void main(){
  vec2 p=(gl_FragCoord.xy-.5*r)/min(r.x,r.y)*2.;
  float a=atan(p.y,p.x),R=.66+.012*sin(t*1.1)+l*(.05+.035*sin(a*3.+t*5.)+.02*sin(a*5.-t*7.)),d=length(p);
  float px=2./min(r.x,r.y);
  // The light it throws around it.
  float halo=exp(-max(d-R,0.)*7.)*(.26+.34*e+.3*l)*smoothstep(1.,.8,d);
  vec3 col=mix(c2,c3,.25)*halo;float al=halo;
  float in_=smoothstep(px*1.5,-px*1.5,d-R);
  if(d<R+px*2.){
    vec2 q=p/R;float qq=min(dot(q,q),1.),z=sqrt(1.-qq);
    // Seen through glass: the middle is larger than the edge.
    vec2 u=q*(.62+.5*(1.-z));
    float w=t*.21;u=mat2(cos(w),-sin(w),sin(w),cos(w))*u;
    vec2 b=vec2(s2(u*1.15+vec2(t*.17,3.)),s2(u*1.15+vec2(9.,-t*.15)));
    float f=s2(u*1.05+b*2.1+t*.06);
    // One dark side, one lit side, and what flows between them.
    float k=smoothstep(.3,.9,f+.42*dot(u,vec2(.75,-.5))+.05*e+.08*l);
    vec3 m=mix(c0,c1,smoothstep(0.,.3,k));m=mix(m,c2,smoothstep(.16,.46,k));m=mix(m,c3,smoothstep(.38,.7,k));m=mix(m,c4,smoothstep(.62,1.,k));
    // Towards the edge the light turns to flame, it does not turn grey.
    m=mix(m,m*c3,(1.-z)*.75);
    float rim=smoothstep(.72,1.,sqrt(qq));
    m+=c2*rim*(.32+.25*e)+c3*pow(rim,6.)*.55;
    m=mix(m,c4,smoothstep(1.-px*5./R,1.-px*2./R,sqrt(qq))*.55);
    col=mix(col,m,in_);al=mix(al,1.,in_);
  }
  // A grain as fine as that of a film.
  col+=(h(gl_FragCoord.xy+fract(t))-.5)*.014*al;
  gl_FragColor=vec4(col,al);
}`;

const rgb = (v: string): [number, number, number] => {
  // The build writes #ffffff as #fff.
  const h = v.trim().replace("#", "").replace(/^(.)(.)(.)$/, "$1$1$2$2$3$3");
  return [0, 2, 4].map((i) => (parseInt(h.slice(i, i + 2), 16) || 0) / 255) as [number, number, number];
};

/** A ball of molten light, alive. `level`: how loud the user speaks (0 to 1). */
export function Orb({ mode, level, className, style }: { mode: OrbMode; level?: () => number; className?: string; style?: CSSProperties }) {
  const box = useRef<HTMLDivElement>(null);
  const now = useRef({ mode, level });
  now.current = { mode, level };
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const canvas = document.createElement("canvas");
    canvas.style.cssText = "display:block;width:100%;height:100%";
    const gl = canvas.getContext("webgl", { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: "low-power" });
    if (!gl) return setFailed(true);
    const shader = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return s;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, shader(gl.VERTEX_SHADER, VERTEX));
    gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FRAGMENT));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return setFailed(true);
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.bindAttribLocation(prog, 0, "p");
    gl.vertexAttribPointer(gl.getAttribLocation(prog, "p"), 2, gl.FLOAT, false, 0, 0);
    const at = (n: string) => gl.getUniformLocation(prog, n);
    const [uR, uT, uE, uL] = [at("r"), at("t"), at("e"), at("l")];
    el.appendChild(canvas);

    // The colours are those of the theme.
    const paint = () => {
      const css = getComputedStyle(document.documentElement);
      for (let i = 0; i < 5; i++) gl.uniform3f(at(`c${i}`), ...rgb(css.getPropertyValue(`--orb-${i}`) || "#ff7a14"));
    };
    paint();
    const themes = new MutationObserver(() => (paint(), still && draw()));
    themes.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-accent"] });

    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const s = { t: 14, speed: 0.5, e: 0, l: 0 };
    const draw = () => {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(uR, canvas.width, canvas.height);
      gl.uniform1f(uT, s.t);
      gl.uniform1f(uE, s.e);
      gl.uniform1f(uL, s.l);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    const size = new ResizeObserver(() => {
      // Sharp enough for a soft drawing, and light for the graphics card.
      const k = Math.min(1.5, window.devicePixelRatio || 1) * Math.min(1, 620 / Math.max(1, Math.min(el.clientWidth, el.clientHeight)));
      canvas.width = Math.max(2, Math.round(el.clientWidth * k));
      canvas.height = Math.max(2, Math.round(el.clientHeight * k));
      draw();
    });
    size.observe(el);

    let raf = 0;
    let last = performance.now();
    const frame = (at: number) => {
      raf = requestAnimationFrame(frame);
      // 30 pictures a second is enough, and leaves the graphics card to the AI model.
      if (at - last < 31 || document.hidden) return;
      const dt = Math.min(0.1, (at - last) / 1000);
      last = at;
      const { mode: m, level: loud } = now.current;
      const [speed, e] = m === "working" ? [2.6, 1] : m === "thinking" ? [1.7, 0.65] : m === "writing" ? [1.3, 0.55] : m === "listening" ? [1.1, 0.45] : [0.5, 0];
      const ease = (k: number) => 1 - Math.exp(-dt * k);
      s.speed += (speed - s.speed) * ease(2);
      s.e += (e - s.e) * ease(1.6);
      s.l += ((m === "listening" ? Math.min(1, Math.sqrt(loud?.() ?? 0) * 1.5) : 0) - s.l) * ease(9);
      s.t += dt * s.speed;
      draw();
    };
    if (!still) raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      size.disconnect();
      themes.disconnect();
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      canvas.remove();
    };
  }, []);

  if (failed)
    return (
      <div className={className}>
        <div className="flex h-full items-center justify-center">
          <BrandMark className="orb-breath h-2/3 w-2/3" />
        </div>
      </div>
    );
  return <div ref={box} className={className} style={style} aria-hidden="true" />;
}
