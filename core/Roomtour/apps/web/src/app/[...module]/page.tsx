import { notFound } from "next/navigation";
import { address, isModule, MODULE_ADDRESSES, type ModuleId } from "@/components/shell/role-menu";
import { InWorkScreen } from "@/features/F19/in-work-screen";
import { en } from "@/i18n/en";

/**
 * The modules of the menu that have no page yet. To build one, add its own
 * folder in src/app, for example src/app/leads/page.tsx. Next.js then uses that
 * page, and you change nothing here.
 */
export const generateStaticParams = () =>
  MODULE_ADDRESSES.map((address) => ({ module: address.slice(1).split("/") }));

// The address decides between this page and "not found", so there is nothing to show before it.
// Known limit: a wrong address shows "not found", but the HTTP status is 200.
export const instant = false;

/** The name of the module in the menu. */
export async function generateMetadata({ params }: PageProps<"/[...module]">) {
  const path = `/${(await params).module.join("/")}`;
  const id = (Object.keys(en.access.menu) as ModuleId[]).find((each) => address(each) === path);
  return { title: `${id ? en.access.menu[id] : "Page not found"} - Room Tour 3D` };
}

export default async function Page({ params }: PageProps<"/[...module]">) {
  const { module } = await params;
  if (!isModule(`/${module.join("/")}`)) notFound();
  return <InWorkScreen />;
}
