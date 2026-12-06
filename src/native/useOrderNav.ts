import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { openOrderTab, publishOrderNav } from "./orderNav";

/** الصفحات التي لا تملك تبويباً خاصاً بها (القطيّة، 404) تنشر الوجهات نفسها بلا تبويب نشط. */
export function useOrderNavNoActive() {
  const navigate = useNavigate();
  useEffect(() => {
    publishOrderNav(null, 0, (id) => openOrderTab(navigate, id));
  }, [navigate]);
}
