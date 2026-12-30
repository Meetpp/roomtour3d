# Features

One folder for each feature: `src/features/<ID>/`, with the ID from `kb/03-frd.md`.

Keep the route file under `src/app/` thin and import the screen from here, so two pairs
never change the same file.

```
src/features/F1/
  f1-screen.tsx     the screen
  f1-parts.tsx      parts that only F1 uses
```

```tsx
// src/app/f1/page.tsx
import { F1Screen } from "@/features/F1/f1-screen";

export default function Page() {
  return <F1Screen />;
}
```

Every call to the API goes in `src/api.ts`, never in a component.
