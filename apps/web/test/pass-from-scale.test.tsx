import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { ConfigContext, makeConfigValue, type PublicConfig } from "@/config/ConfigProvider";
import { SessionContext } from "@/session/SessionProvider";
import { PaperForm } from "@/setup/CurriculumScreen";
import { fakeSession } from "./session";

vi.mock("next/navigation", () => ({ usePathname: () => "/portal/setup/subjects", useRouter: () => ({ replace: vi.fn(), push: vi.fn() }) }));

// A school whose pass marks come from its grade table (the first school, 2026-12-04) asks for none on a subject.
const offering = { id: "o1", subject: { name: "Science" }, fullMarksHundredths: 10000, practicalHundredths: 2500, passTheoryHundredths: 2700, passPracticalHundredths: 1000 } as unknown as Parameters<typeof PaperForm>[0]["offering"];
const render = (passFromScale: boolean) => {
  const config = { school: { name: "School", passMarksPerSubject: true, passFromScale }, sections: [], modules: {}, terms: {} } as unknown as PublicConfig;
  return renderToStaticMarkup(
    <ConfigContext.Provider value={makeConfigValue("ready", config)}>
      <SessionContext.Provider value={fakeSession({ status: "signedIn", me: { id: "u", name: "Someone", roles: [{ role: "coordinator", scope: "institution" }] } })}>
        <PaperForm offering={offering} onSaved={() => {}} />
      </SessionContext.Provider>
    </ConfigContext.Provider>,
  );
};

describe("pass marks on a subject's paper", () => {
  it("are asked for in a school that types them", () => {
    const html = render(false);
    expect(html).toContain("Theory: pass marks");
    expect(html).toContain("Practical: pass marks");
  });

  it("are not asked for where the grade table gives them, and the form says why", () => {
    const html = render(true);
    expect(html).not.toContain("Theory: pass marks");
    expect(html).not.toContain("Practical: pass marks");
    expect(html).toContain("Pass marks come from the school&#x27;s grade table");
  });
});
