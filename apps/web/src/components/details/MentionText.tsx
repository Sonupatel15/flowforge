import { splitMentions } from '@/lib/mentions';
import { cn } from '@/lib/utils';

interface MentionTextProps {
  text: string;
  knownNames: readonly string[];
  /** Mentions of this name get a stronger highlight. */
  currentUser: string;
}

/** Comment text with `@mentions` highlighted. */
export function MentionText({
  text,
  knownNames,
  currentUser,
}: MentionTextProps): React.JSX.Element {
  const me = currentUser.trim().toLowerCase();
  return (
    <>
      {splitMentions(text, knownNames).map((segment, index) => {
        if (segment.kind === 'text') {
          return <span key={index}>{segment.value}</span>;
        }
        const isMe = Boolean(me) && segment.name?.toLowerCase() === me;
        return (
          <span
            key={index}
            className={cn(
              'rounded px-0.5 font-semibold',
              isMe
                ? 'bg-amber-200 text-amber-950 dark:bg-amber-400/30 dark:text-amber-100'
                : 'bg-primary/10 text-primary',
            )}
          >
            {segment.value}
          </span>
        );
      })}
    </>
  );
}
