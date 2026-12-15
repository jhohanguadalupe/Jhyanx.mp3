export function AppBackdrop() {
  return (
    <div className="backdrop-root" aria-hidden="true">
      <div className="backdrop-grid" />
      <div
        className="backdrop-ambient"
        style={{
          background:
            'linear-gradient(155deg, var(--accent-16, #00F0FF16) 0%, var(--accent-secondary-0c, #A855F70C) 35%, rgba(6, 7, 11, 0.36) 70%, rgba(6, 7, 11, 0.92) 100%)',
        }}
      />
    </div>
  );
}
