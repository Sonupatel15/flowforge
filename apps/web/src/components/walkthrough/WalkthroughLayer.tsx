import { WalkthroughLibrary } from '@/components/walkthrough/WalkthroughLibrary';
import { WalkthroughPlayer } from '@/components/walkthrough/WalkthroughPlayer';
import { WalkthroughRecorder } from '@/components/walkthrough/WalkthroughRecorder';
import { useWalkthroughStore } from '@/store/walkthroughStore';

/** Mounts the walkthrough recorder, player and library when they are open. */
export function WalkthroughLayer(): React.JSX.Element {
  const recorder = useWalkthroughStore((state) => state.recorder);
  const playerId = useWalkthroughStore((state) => state.playerId);
  return (
    <>
      {recorder && (
        <WalkthroughRecorder key={recorder.storyId ?? 'free-form'} storyId={recorder.storyId} />
      )}
      {playerId && <WalkthroughPlayer key={playerId} id={playerId} />}
      <WalkthroughLibrary />
    </>
  );
}
