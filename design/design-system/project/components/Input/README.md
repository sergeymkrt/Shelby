# Input

Поле на основе shadcn Input с Label: подпись сверху, поле `card` с границей `input`, подсказка снизу.

- Разметка: `.sh-field` > `label.sh-label` + `input.sh-input` + `.sh-hint`. Так же оформляются Textarea и Select.
- Фокус: граница `ring` и мягкое кольцо `glow`.
- Ошибка: `aria-invalid="true"` и `sh-field--invalid`. Граница и подсказка в `ems-foreground`, подсказка говорит, как исправить.
- Поля с ID, суммами и телефонами набираются моно (`sh-mono`).
- Плейсхолдер показывает формат и не повторяет подпись.
