// A media element's properties with no attribute, rendered on the server, for test/ssr.test.tsx.
export const Written = () => <audio src="/a.mp3" volume={0.3} playbackRate={1.5} currentTime={2} preservesPitch={false} muted loop />;
export const Spread = (p: { props: Record<string, unknown> }) => <video {...p.props} />;
