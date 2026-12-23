import { useEffect, useState } from "react";
import { Link } from "react-router";
import { api } from "../api";
import { SiteNote } from "../components/SiteNote";
import { TopBar } from "../components/TopBar";
import { fromBoards as signInCopy } from "../copy/sign-in";
import { drafts, fromBoards } from "../copy/you";
import { usePageTitle } from "../page-title";
import { useSession } from "../session";
import "./You.css";

/**
 * Board: Settings, reached from "What I know about you". Of the board's
 * rows three are here: whether the companion remembers how the student works
 * (docs/spec.md, "设置": "是否记下学生做法的开关（关闭即清空）"), whether it asks
 * "How's it going?" when they pause, and who is signed in, with "Sign out", which sat in the desk's header until this page
 * existed.
 *
 * The other rows wait for what they switch: where the student usually
 * writes, the calculator, the phone used as a camera, tests
 * that have come back, what happens after the last exam, and deleting
 * everything with the account.
 */
export function Settings() {
  const { settings } = fromBoards;
  usePageTitle(settings.title);
  const { session, signOut } = useSession();
  /** Whether the companion remembers; undefined until the backend has said. */
  const [remembers, setRemembers] = useState<boolean>();
  /** Whether it checks in when the student pauses; undefined until the backend has said. */
  const [checksIn, setChecksIn] = useState<boolean>();
  const [note, setNote] = useState<string>();

  useEffect(() => {
    let current = true;
    api.you
      .$get()
      .then(async (response) => {
        if (!response.ok) throw new Error(String(response.status));
        const you = await response.json();
        // A student who has not been asked yet is not remembered.
        if (!current) return;
        setRemembers(you.remembers === true);
        setChecksIn(you.checksIn);
      })
      .catch(() => current && setNote(drafts.failed));
    return () => {
      current = false;
    };
  }, []);

  /** The switch moves at once. If the backend did not hear, it moves back and the site says so. */
  async function remember(on: boolean) {
    setNote(undefined);
    setRemembers(on);
    try {
      const response = await api.you.remembers.$put({ json: { remembers: on } });
      if (!response.ok) throw new Error(String(response.status));
    } catch {
      setRemembers(!on);
      setNote(drafts.notSaved);
    }
  }

  async function checkIn(on: boolean) {
    setNote(undefined);
    setChecksIn(on);
    try {
      const response = await api.you["checks-in"].$put({ json: { checksIn: on } });
      if (!response.ok) throw new Error(String(response.status));
    } catch {
      setChecksIn(!on);
      setNote(drafts.notSaved);
    }
  }

  return (
    <div className="you-page">
      <TopBar current="you" />
      <main className="settings-main">
        <Link className="settings-back" to="/you">
          {settings.back}
        </Link>
        <h1 className="settings-title">{settings.title}</h1>
        {note && <SiteNote>{note}</SiteNote>}
        <section className="settings-card" aria-labelledby="settings-companion">
          <h2 className="settings-card-title" id="settings-companion">
            {settings.companion}
          </h2>
          <div className="settings-row">
            <div className="settings-row-words">
              <div className="settings-row-name">{settings.remembers}</div>
              <div className="settings-row-sub">{settings.remembersSub}</div>
            </div>
            <Switch name={settings.remembers} on={remembers} onSwitch={(on) => void remember(on)} />
          </div>
          <div className="settings-row">
            <div className="settings-row-words">
              <div className="settings-row-name">{settings.checksIn}</div>
              <div className="settings-row-sub">{settings.checksInSub}</div>
            </div>
            <Switch name={settings.checksIn} on={checksIn} onSwitch={(on) => void checkIn(on)} />
          </div>
        </section>
        <section className="settings-card" aria-labelledby="settings-you">
          <h2 className="settings-card-title" id="settings-you">
            {settings.you}
          </h2>
          <div className="settings-row">
            <div className="settings-row-words">
              <div className="settings-row-name">{session.state === "signed-in" ? session.email : ""}</div>
            </div>
            <button className="button-quiet" type="button" onClick={() => void signOut()}>
              {signInCopy.signOut}
            </button>
          </div>
        </section>
      </main>
    </div>
  );
}

/** One switch of the page. `on` is undefined until the backend has said how it stands. */
function Switch(props: { name: string; on: boolean | undefined; onSwitch: (on: boolean) => void }) {
  return (
    <button
      className="settings-switch"
      type="button"
      role="switch"
      aria-checked={props.on === true}
      aria-label={props.name}
      disabled={props.on === undefined}
      onClick={() => props.onSwitch(!props.on)}
    >
      <span className="settings-switch-track">
        <span className="settings-switch-knob" />
      </span>
    </button>
  );
}
