/** Button chevron that grows a shaft on hover and becomes an arrow (styles in globals.css). */
export function Arrow() {
  return (
    <svg className="arrow" width="12" height="12" viewBox="0 0 12 12" aria-hidden>
      <path className="arrow-shaft" d="M1 6 H9" />
      <path className="arrow-head" d="M5.5 2.5 L9 6 L5.5 9.5" />
    </svg>
  );
}
