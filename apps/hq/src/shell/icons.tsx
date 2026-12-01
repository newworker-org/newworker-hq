// The small icons of the top line, as in product/specs/structure/hq-chat-preview.html: 16 px,
// a 1.6 line, square ends, one colour (the text's). They are plain paths: no icon package.

const PATHS = {
  find: (
    <>
      <circle cx="11" cy="11" r="6" />
      <path d="M20 20l-4.5-4.5" />
    </>
  ),
  ask: <path d="M4 4h16v12H10l-6 4z" />,
} as const;

export function Icon({ name }: { name: keyof typeof PATHS }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className="size-4 flex-none fill-none stroke-current stroke-[1.6] [stroke-linecap:square] [stroke-linejoin:miter]"
    >
      {PATHS[name]}
    </svg>
  );
}
