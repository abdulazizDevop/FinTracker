import { useEffect, useRef } from 'react';

export function Animated3DBackground() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animationId: number;
    let time = 0;
    const c = ctx;

    const w = () => window.innerWidth;
    const h = () => window.innerHeight;

    const resize = () => {
      canvas.width = w() * window.devicePixelRatio;
      canvas.height = h() * window.devicePixelRatio;
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.scale(window.devicePixelRatio, window.devicePixelRatio);
    };
    resize();
    window.addEventListener('resize', resize);

    interface Block3D {
      x: number;
      baseY: number;
      y: number;
      z: number;
      size: number;
      rotation: number;
      rotSpeed: number;
      floatSpeed: number;
      floatOffset: number;
      color: string;
      opacity: number;
    }

    interface Particle {
      x: number;
      y: number;
      vx: number;
      vy: number;
      size: number;
      color: string;
      opacity: number;
      pulseSpeed: number;
      pulseOffset: number;
    }

    const blocks: Block3D[] = Array.from({ length: 10 }, () => {
      const x = Math.random() * w();
      const baseY = Math.random() * h();
      return {
        x, baseY, y: baseY,
        z: Math.random() * 0.5 + 0.1,
        size: Math.random() * 50 + 15,
        rotation: Math.random() * Math.PI * 2,
        rotSpeed: (Math.random() - 0.5) * 0.005,
        floatSpeed: Math.random() * 0.003 + 0.001,
        floatOffset: Math.random() * Math.PI * 2,
        color: ['#7c3aed', '#a855f7', '#6d28d9', '#8b5cf6', '#4c1d95', '#5b21b6'][Math.floor(Math.random() * 6)],
        opacity: Math.random() * 0.12 + 0.04,
      };
    });

    const particles: Particle[] = Array.from({ length: 40 }, () => ({
      x: Math.random() * w(),
      y: Math.random() * h(),
      vx: (Math.random() - 0.5) * 0.25,
      vy: (Math.random() - 0.5) * 0.25,
      size: Math.random() * 2.5 + 0.8,
      color: Math.random() > 0.5 ? '#a855f7' : '#7c3aed',
      opacity: Math.random() * 0.4 + 0.15,
      pulseSpeed: Math.random() * 0.01 + 0.003,
      pulseOffset: Math.random() * Math.PI * 2,
    }));

    function drawBlock(b: Block3D) {
      b.y = b.baseY + Math.sin(time * b.floatSpeed + b.floatOffset) * 35;
      b.rotation += b.rotSpeed;

      c.save();
      c.translate(b.x, b.y);
      c.rotate(b.rotation);

      const scale = b.z;
      const s = b.size * scale;

      // 3D shadow layers
      for (let i = 3; i > 0; i--) {
        c.globalAlpha = b.opacity * 0.25 / i;
        c.fillStyle = b.color;
        c.beginPath();
        c.roundRect(-s / 2 + i * 1.5, -s / 2 + i * 1.5, s, s, s * 0.12);
        c.fill();
      }

      // Main face
      c.globalAlpha = b.opacity;
      c.fillStyle = b.color;
      c.beginPath();
      c.roundRect(-s / 2, -s / 2, s, s, s * 0.12);
      c.fill();

      // Inner glow
      const grad = c.createRadialGradient(0, 0, 0, 0, 0, s * 0.5);
      grad.addColorStop(0, 'rgba(221, 214, 254, 0.15)');
      grad.addColorStop(1, 'rgba(124, 58, 237, 0)');
      c.fillStyle = grad;
      c.beginPath();
      c.roundRect(-s / 2, -s / 2, s, s, s * 0.12);
      c.fill();

      // Top highlight edge
      c.strokeStyle = `rgba(216, 180, 254, ${b.opacity * 0.7})`;
      c.lineWidth = 0.8;
      c.beginPath();
      c.moveTo(-s / 2, -s / 2);
      c.lineTo(s / 2, -s / 2);
      c.stroke();

      c.restore();
    }

    function drawParticle(p: Particle) {
      p.x += p.vx;
      p.y += p.vy;
      if (p.x < -10) p.x = w() + 10;
      if (p.x > w() + 10) p.x = -10;
      if (p.y < -10) p.y = h() + 10;
      if (p.y > h() + 10) p.y = -10;

      const pulse = 0.5 + 0.5 * Math.sin(time * p.pulseSpeed + p.pulseOffset);
      const op = p.opacity * pulse;

      // Outer glow
      const grad = c.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.size * 5);
      grad.addColorStop(0, p.color);
      grad.addColorStop(0.3, p.color + '40');
      grad.addColorStop(1, p.color + '00');
      c.fillStyle = grad;
      c.globalAlpha = op * 0.4;
      c.beginPath();
      c.arc(p.x, p.y, p.size * 5, 0, Math.PI * 2);
      c.fill();

      // Core
      c.globalAlpha = op;
      c.fillStyle = '#d8b4fe';
      c.beginPath();
      c.arc(p.x, p.y, p.size * 0.6, 0, Math.PI * 2);
      c.fill();

      c.globalAlpha = 1;
    }

    function drawConnections() {
      const maxDist = 130;
      for (let i = 0; i < particles.length; i++) {
        for (let j = i + 1; j < particles.length; j++) {
          const dx = particles[i].x - particles[j].x;
          const dy = particles[i].y - particles[j].y;
          const dist = Math.sqrt(dx * dx + dy * dy);
          if (dist < maxDist) {
            const op = (1 - dist / maxDist) * 0.07 * (0.5 + 0.5 * Math.sin(time * 0.003));
            c.strokeStyle = `rgba(168, 85, 247, ${op})`;
            c.lineWidth = 0.5;
            c.beginPath();
            c.moveTo(particles[i].x, particles[i].y);
            c.lineTo(particles[j].x, particles[j].y);
            c.stroke();
          }
        }
      }
    }

    function drawGradientOrbs() {
      // Purple large orb
      const ox1 = w() * 0.3 + Math.sin(time * 0.001) * 80;
      const oy1 = h() * 0.2 + Math.cos(time * 0.0008) * 60;
      const g1 = c.createRadialGradient(ox1, oy1, 0, ox1, oy1, 300);
      g1.addColorStop(0, 'rgba(124, 58, 237, 0.12)');
      g1.addColorStop(0.5, 'rgba(124, 58, 237, 0.04)');
      g1.addColorStop(1, 'rgba(124, 58, 237, 0)');
      c.fillStyle = g1;
      c.fillRect(0, 0, w(), h());

      // Violet secondary orb
      const ox2 = w() * 0.75 + Math.cos(time * 0.0012) * 100;
      const oy2 = h() * 0.75 + Math.sin(time * 0.0009) * 80;
      const g2 = c.createRadialGradient(ox2, oy2, 0, ox2, oy2, 250);
      g2.addColorStop(0, 'rgba(168, 85, 247, 0.08)');
      g2.addColorStop(0.5, 'rgba(168, 85, 247, 0.03)');
      g2.addColorStop(1, 'rgba(168, 85, 247, 0)');
      c.fillStyle = g2;
      c.fillRect(0, 0, w(), h());

      // Accent orb
      const ox3 = w() * 0.15 + Math.sin(time * 0.0015) * 60;
      const oy3 = h() * 0.6 + Math.cos(time * 0.0013) * 50;
      const g3 = c.createRadialGradient(ox3, oy3, 0, ox3, oy3, 180);
      g3.addColorStop(0, 'rgba(139, 92, 246, 0.06)');
      g3.addColorStop(1, 'rgba(139, 92, 246, 0)');
      c.fillStyle = g3;
      c.fillRect(0, 0, w(), h());
    }

    function drawGrid() {
      const step = 70;
      const pulse = 0.5 + 0.5 * Math.sin(time * 0.002);
      c.strokeStyle = `rgba(124, 58, 237, ${0.025 * pulse})`;
      c.lineWidth = 0.5;
      for (let x = 0; x < w(); x += step) {
        c.beginPath();
        c.moveTo(x, 0);
        c.lineTo(x, h());
        c.stroke();
      }
      for (let y = 0; y < h(); y += step) {
        c.beginPath();
        c.moveTo(0, y);
        c.lineTo(w(), y);
        c.stroke();
      }
    }

    function drawRings() {
      const cx = w() * 0.5 + Math.sin(time * 0.0005) * 40;
      const cy = h() * 0.3 + Math.cos(time * 0.0004) * 30;

      for (let i = 0; i < 3; i++) {
        const r = 60 + i * 45 + Math.sin(time * 0.002 + i) * 8;
        const rot = time * 0.001 * (i % 2 === 0 ? 1 : -1);

        c.save();
        c.translate(cx, cy);
        c.rotate(rot);
        c.scale(1, 0.35);
        c.strokeStyle = `rgba(168, 85, 247, ${0.06 - i * 0.015})`;
        c.lineWidth = 1.5;
        c.beginPath();
        c.arc(0, 0, r, 0, Math.PI * 2);
        c.stroke();
        c.restore();
      }
    }

    function drawHexagons() {
      const hexCount = 5;
      for (let i = 0; i < hexCount; i++) {
        const cx = (w() / (hexCount + 1)) * (i + 1) + Math.sin(time * 0.0007 + i * 2) * 20;
        const cy = h() * 0.8 + Math.cos(time * 0.0006 + i * 1.5) * 20;
        const size = 20 + Math.sin(time * 0.001 + i) * 5;
        const rot = time * 0.0008 + i;

        c.save();
        c.translate(cx, cy);
        c.rotate(rot);

        const op = 0.04 + 0.02 * Math.sin(time * 0.003 + i);
        c.strokeStyle = `rgba(168, 85, 247, ${op})`;
        c.lineWidth = 1;
        c.beginPath();
        for (let j = 0; j < 6; j++) {
          const angle = (Math.PI / 3) * j;
          const hx = Math.cos(angle) * size;
          const hy = Math.sin(angle) * size;
          if (j === 0) c.moveTo(hx, hy);
          else c.lineTo(hx, hy);
        }
        c.closePath();
        c.stroke();
        c.restore();
      }
    }

    function animate() {
      time++;
      c.clearRect(0, 0, w(), h());

      drawGradientOrbs();
      drawGrid();
      drawRings();
      drawHexagons();
      drawConnections();
      particles.forEach(drawParticle);
      blocks.forEach(drawBlock);

      animationId = requestAnimationFrame(animate);
    }

    animate();

    return () => {
      cancelAnimationFrame(animationId);
      window.removeEventListener('resize', resize);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="fixed inset-0 w-full h-full pointer-events-none"
      style={{ zIndex: 0 }}
    />
  );
}
