/**
 * Aparência inicial dos controles do Unity, como ela é antes de qualquer regra do projeto.
 * As medidas foram tiradas do Unity 6000.6 com uma tela de teste.
 */
export const DEFAULT_THEME = `
:root { font-size: 14px; color: #1B1B1B; -unity-text-align: upper-left; white-space: normal; }
.unity-label { padding: 4px 2px 4px 1px; margin: 4px 4px 2px 2px; white-space: nowrap; flex-shrink: 0; }
.unity-button, .unity-repeat-button { padding: 10px 12px; margin: 2px 4px; border-width: 1px; border-color: #8F8F8F; background-color: #BCBCBC; -unity-text-align: middle-center; white-space: nowrap; flex-shrink: 0; }
.unity-button:hover { background-color: #C8C8C8; }
.unity-button:active { background-color: #EBEBEB; }
.unity-box { background-color: #BCBCBC; border-width: 1px; border-color: #8F8F8F; padding: 2px; }
.unity-disabled { opacity: 0.5; }

.unity-base-field { flex-direction: row; margin: 2px 4px; flex-shrink: 0; }
.unity-base-field__label { width: 150px; }
.unity-base-field__input { flex-direction: row; flex-grow: 1; flex-shrink: 0; }
.unity-base-text-field, .unity-base-popup-field__input { white-space: nowrap; }
.unity-base-text-field__input { flex-shrink: 1; padding: 10px; border-width: 1px; border-color: #8F8F8F; background-color: #F0F0F0; -unity-text-align: middle-left; }
.unity-text-element--inner-input-field-component { flex-grow: 1; flex-shrink: 0; padding: 0 2px; }
.unity-base-text-field__input--multiline { -unity-text-align: upper-left; white-space: normal; }

.unity-toggle__input { height: 30px; align-items: center; }
.unity-toggle__checkmark { width: 24px; height: 24px; border-width: 1px; border-color: #8F8F8F; background-color: #F0F0F0; flex-shrink: 0; }
.unity-toggle__text { margin: 0 4px 2px 4px; }
.unity-radio-button { margin-bottom: 3px; }
.unity-radio-button__label { padding-top: 0; padding-bottom: 0; }
.unity-radio-button__checkmark-background { width: 24px; height: 24px; border-width: 1px; border-color: #8F8F8F; border-radius: 12px; background-color: #F0F0F0; align-items: center; justify-content: center; flex-shrink: 0; }
.unity-radio-button__checkmark { width: 12px; height: 12px; border-radius: 6px; flex-shrink: 0; }
.unity-radio-button:checked .unity-radio-button__checkmark { background-color: #323232; }

.unity-base-slider__input { height: 30px; }
.unity-base-slider__drag-container { flex-grow: 1; }
.unity-base-slider__tracker { position: absolute; top: 50%; left: 0; right: 0; height: 6px; margin-top: -3px; border-width: 1px; border-color: #8F8F8F; background-color: #7E7E7E; }
.unity-base-slider__dragger { position: absolute; top: 50%; width: 8px; height: 24px; margin-top: -12px; border-width: 1px; border-color: #8F8F8F; background-color: #F0F0F0; }
.unity-base-slider--vertical { flex-direction: column; }
.unity-base-slider--vertical .unity-base-slider__input { height: auto; width: 30px; min-height: 60px; }
.unity-base-slider--vertical .unity-base-slider__tracker { top: 0; bottom: 0; left: 50%; right: auto; width: 6px; height: auto; margin: 0 0 0 -3px; }
.unity-base-slider--vertical .unity-base-slider__dragger { top: auto; left: 50%; width: 24px; height: 8px; margin: 0 0 0 -12px; }

.unity-progress-bar { margin: 4px; flex-shrink: 0; }
.unity-progress-bar__background { height: 24px; border-width: 1px; border-color: #8F8F8F; background-color: #BCBCBC; }
.unity-progress-bar__progress { position: absolute; top: 0; bottom: 0; left: 0; margin: 2px; background-color: #E7E7E7; }
.unity-progress-bar__title-container { flex-grow: 1; flex-direction: row; justify-content: center; }
.unity-progress-bar__title { padding: 0 12px; margin: 0; -unity-text-align: middle-center; }

.unity-base-popup-field__input { padding: 10px 12px; margin-left: 4px; border-width: 1px; border-color: #8F8F8F; background-color: #BCBCBC; -unity-text-align: middle-left; justify-content: space-between; align-items: center; }
.unity-base-popup-field__text { flex-grow: 1; margin-right: 40px; min-height: 16px; }
.unity-base-popup-field__arrow { width: 10px; height: 10px; }

.unity-foldout__toggle { height: 26px; }
.unity-foldout__input { height: 26px; align-items: flex-start; }
.unity-foldout__checkmark { width: 22px; height: 22px; margin: 2px 4px 0 4px; border-width: 0; background-color: transparent; }
.unity-foldout__text { margin: 0 4px 2px 1px; }
.unity-foldout__content { margin-left: 30px; }
.unity-group-box { padding: 5px 0 5px 3px; margin: 6px 4px 2px 4px; flex-shrink: 0; }
.unity-group-box__label { margin-top: -5px; margin-bottom: 5px; }

.unity-scroll-view__content-and-vertical-scroll-container { flex-direction: row; flex-grow: 1; }
.unity-scroll-view__content-viewport { flex-grow: 1; flex-direction: column; overflow: scroll; }
.unity-scroll-view__content-container { flex-shrink: 0; }
.unity-scroll-view--horizontal .unity-scroll-view__content-viewport, .unity-scroll-view--horizontal .unity-scroll-view__content-container { flex-direction: row; }
.unity-scroller--vertical { width: 24px; flex-shrink: 0; }
.unity-scroller__low-button, .unity-scroller__high-button { height: 24px; border-width: 1px; border-color: #8F8F8F; background-color: #F0F0F0; align-items: center; justify-content: center; }
.unity-scroller__slider { flex-grow: 1; background-color: #BCBCBC; margin: 0; }
.unity-scroller__dragger { height: 50%; margin: 0 3px; border-width: 1px; border-color: #8F8F8F; background-color: #E7E7E7; }
`
