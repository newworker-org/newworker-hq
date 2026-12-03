// The strip at the bottom of every page. F1b fills it with the live line. Until then it only
// keeps its place: one thin row, owned by the strip and by nothing else.

export function Strip() {
  return <footer className="h-row flex-none border-t border-grey-2 bg-night" />;
}
