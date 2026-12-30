import { Suspense } from "react";
import { notFound } from "next/navigation";
import { findHome, HOMES } from "@/features/F4-F8/home";
import { VisitTracker } from "@/features/F13/visit-tracker";
import { InterestBar } from "@/features/F20/interest-bar";
import { HomeLoading, HomeScreen } from "@/features/F4-F8/home-screen";

export const metadata = { title: "Sun and rooms - Room Tour 3D" };

export const generateStaticParams = () => HOMES.map(({ id }) => ({ id }));

async function Content({ params }: Pick<PageProps<"/homes/[id]">, "params">) {
  const { id } = await params;
  const home = findHome(id);
  if (!home) notFound();
  return (
    <>
      <VisitTracker homeId={id}>
        <HomeScreen id={id} />
      </VisitTracker>
      <InterestBar home={{ homeId: id, name: home.name }} />
    </>
  );
}

export default function Page({ params }: PageProps<"/homes/[id]">) {
  return (
    <Suspense fallback={<HomeLoading />}>
      <Content params={params} />
    </Suspense>
  );
}
