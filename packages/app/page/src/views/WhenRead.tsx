// A view before and after its read (specification of the app, "The
// views"): nothing until the read answers, why it failed with "Try
// again", and the view itself only once there is something to show. So
// no view shows "not read" as "none".
import { useState, type ReactNode } from "react";
import { useApp, type Reads } from "../state.tsx";
import { Icon } from "../ui.tsx";

/** What a failed read is called, in a view and in a part of one. */
export const notRead: Record<keyof Reads, string> = {
  pod: "Your Pod could not be read",
  shared: "What others share with you could not be read",
  contacts: "Your contacts could not be read",
};

export function WhenRead({
  of,
  children,
}: {
  of: keyof Reads;
  children: ReactNode;
}) {
  const app = useApp();
  const [trying, setTrying] = useState(false);
  const read = app.reads[of];
  if (read === "read") return children;
  if (read === "reading") return <div className="page" />;
  return (
    <div className="page">
      <div className="caught">
        <span className="ring neutral">{Icon.alert}</span>
        <b>{notRead[of]}</b>
        <span className="sub">{read.failed}</span>
        <button
          type="button"
          className="btn"
          disabled={trying}
          onClick={() => {
            setTrying(true);
            void app.refresh().finally(() => {
              setTrying(false);
            });
          }}
        >
          Try again
        </button>
      </div>
    </div>
  );
}
