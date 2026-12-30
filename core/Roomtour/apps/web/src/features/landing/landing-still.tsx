import Image from "next/image";
import home from "./sample-home.jpg";

/** The house as a still picture, for a browser that cannot show 3D. */
export function LandingStill() {
  return (
    <Image src={home} alt="A sample two-storey house with a garden and a pool, in the morning" fill sizes="100vw" className="object-cover" />
  );
}
