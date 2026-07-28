import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';

interface BellToggleProps {
  onToggle: () => void;
  isDark: boolean;
}

export function BellToggle({ onToggle, isDark }: BellToggleProps) {
  const [isPulled, setIsPulled] = useState(false);
  const [isHovered, setIsHovered] = useState(false);

  const handleClick = () => {
    if (isPulled) return;
    setIsPulled(true);
    setTimeout(() => {
      onToggle();
    }, 300);
    setTimeout(() => {
      setIsPulled(false);
    }, 650);
  };

  return (
    <motion.button
      onClick={handleClick}
      onHoverStart={() => setIsHovered(true)}
      onHoverEnd={() => setIsHovered(false)}
      className="relative flex flex-col items-center cursor-pointer select-none"
      aria-label="Переключить тему"
      whileTap={{ scale: 0.95 }}
    >
      {/* Wire / cord */}
      <motion.div
        animate={{
          height: isPulled ? 38 : 24,
          rotate: isHovered && !isPulled ? [0, -3, 3, -2, 1, 0] : 0,
        }}
        transition={{
          height: { type: 'spring', stiffness: 350, damping: 14 },
          rotate: { duration: 1.2, repeat: isHovered && !isPulled ? Infinity : 0, repeatType: 'mirror' as const },
        }}
        className="w-[2px] rounded-full origin-top"
        style={{
          background: isDark
            ? 'linear-gradient(180deg, rgba(168,85,247,0.5), rgba(168,85,247,0.8))'
            : 'linear-gradient(180deg, rgba(0,0,0,0.3), rgba(0,0,0,0.5))',
        }}
      />

      {/* Lamp assembly */}
      <motion.div
        animate={{
          rotate: isPulled
            ? [0, -22, 18, -12, 5, 0]
            : isHovered
              ? [0, -5, 5, -3, 2, 0]
              : 0,
          y: isPulled ? 8 : 0,
        }}
        transition={{
          rotate: isPulled
            ? { duration: 0.7, ease: [0.22, 1, 0.36, 1] }
            : { duration: 1.5, repeat: isHovered ? Infinity : 0, repeatType: 'mirror' as const, ease: 'easeInOut' },
          y: { type: 'spring', stiffness: 280, damping: 12 },
        }}
        className="relative flex flex-col items-center"
        style={{ transformOrigin: 'top center' }}
      >
        {/* Socket */}
        <div
          className="relative z-10"
          style={{
            width: 14,
            height: 10,
            borderRadius: '3px 3px 2px 2px',
            background: isDark
              ? 'linear-gradient(180deg, #555 0%, #2a2a2a 100%)'
              : 'linear-gradient(180deg, #666 0%, #333 100%)',
            boxShadow: isDark
              ? '0 1px 4px rgba(0,0,0,0.4), 0 0 10px rgba(168,85,247,0.15)'
              : '0 1px 4px rgba(0,0,0,0.3)',
          }}
        >
          <div
            className="absolute bottom-0 left-1/2 -translate-x-1/2"
            style={{
              width: 16,
              height: 3,
              borderRadius: '1px',
              background: isDark
                ? 'linear-gradient(180deg, #777 0%, #444 100%)'
                : 'linear-gradient(180deg, #777 0%, #444 100%)',
            }}
          />
        </div>

        {/* Bulb */}
        <div
          className="relative -mt-[1px]"
          style={{
            width: 24,
            height: 26,
            borderRadius: '6px 6px 12px 12px',
            background: isDark
              ? 'radial-gradient(circle at 50% 45%, rgba(255,240,200,0.95) 0%, rgba(255,220,140,0.8) 40%, rgba(255,200,100,0.5) 70%, rgba(255,180,60,0.2) 100%)'
              : 'radial-gradient(circle at 40% 35%, rgba(255,255,255,0.5) 0%, rgba(220,220,220,0.3) 40%, rgba(200,200,200,0.15) 100%)',
            border: isDark
              ? '1px solid rgba(255,220,150,0.3)'
              : '1px solid rgba(0,0,0,0.1)',
            boxShadow: isDark
              ? '0 0 24px rgba(255,200,100,0.6), 0 0 48px rgba(255,180,60,0.3), inset 0 0 10px rgba(255,220,150,0.3)'
              : '0 2px 8px rgba(0,0,0,0.08), inset 0 1px 3px rgba(255,255,255,0.4)',
          }}
        >
          {/* Filament */}
          <svg
            viewBox="0 0 24 26"
            className="absolute inset-0 w-full h-full"
            style={{ opacity: isDark ? 0.7 : 0.15 }}
          >
            <line x1="10" y1="3" x2="9" y2="15" stroke={isDark ? '#ffcc66' : '#888'} strokeWidth="0.7" />
            <line x1="14" y1="3" x2="15" y2="15" stroke={isDark ? '#ffcc66' : '#888'} strokeWidth="0.7" />
            <path d="M9,15 Q12,20 15,15" fill="none" stroke={isDark ? '#ffcc66' : '#888'} strokeWidth="0.7" />
          </svg>

          {/* Glass highlight */}
          <div
            className="absolute top-1 left-1 w-2.5 h-5 rounded-full"
            style={{
              background: 'linear-gradient(180deg, rgba(255,255,255,0.5) 0%, transparent 100%)',
              opacity: isDark ? 0.5 : 0.6,
            }}
          />
        </div>

        {/* Glow halo */}
        <AnimatePresence>
          {isDark && (
            <motion.div
              initial={{ opacity: 0, scale: 0.2 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.2 }}
              transition={{ duration: 0.6, ease: 'easeOut' }}
              className="absolute pointer-events-none"
              style={{
                top: 10,
                left: '50%',
                transform: 'translateX(-50%)',
                width: 56,
                height: 56,
                borderRadius: '50%',
                background: 'radial-gradient(circle, rgba(255,210,120,0.2) 0%, rgba(255,180,60,0.06) 50%, transparent 70%)',
                filter: 'blur(4px)',
              }}
            />
          )}
        </AnimatePresence>
      </motion.div>
    </motion.button>
  );
}
