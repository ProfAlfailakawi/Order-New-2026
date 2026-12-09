import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { guardedSitePath, openOrderTab, publishOrderNav } from "./orderNav";

/** الصفحات التي لا تملك تبويباً خاصاً بها (القطيّة، 404) تنشر الوجهات نفسها بلا تبويب نشط. */
export function useOrderNavNoActive() {
  const navigate = useNavigate();
  useEffect(() => {
    publishOrderNav(null, 0, (id) => openOrderTab(navigate, id), undefined, undefined, {
      go: (path) => {
        const safe = guardedSitePath(path, { pathname: window.location.pathname, search: window.location.search });
        if (!safe) return false;
        window.location.assign(safe);
        return true;
      },
      intent: (id) => {
        // صفحة الدفع المقسوم: لا تُترك من وجهةٍ لم ينقرها الشخص.
        if (/^\/split\//.test(window.location.pathname)) return false;
        openOrderTab(navigate, id);
        return true;
      },
    });
  }, [navigate]);
}
