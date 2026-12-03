import reactHooks from "eslint-plugin-react-hooks";
import base from "./eslint.config.js";

/** ESLint для пакетов с React: общий конфиг + правила хуков. */
export default [...base, reactHooks.configs.flat.recommended];
