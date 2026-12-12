import { cn } from '@dfs/ui/lib/utils'
import { type SVGProps, useId } from 'react'
import { useSetting } from '@/lib/settings'
import { type ProviderId, providerSettingKey } from '../../../../shared/api'

type IconProps = SVGProps<SVGSVGElement>

export function OpenAIIcon({ className, ...props }: IconProps) {
  return (
    <svg
      {...props}
      aria-hidden="true"
      preserveAspectRatio="xMidYMid"
      viewBox="100 100 411 411"
      className={cn('fill-current', className)}
    >
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M252.794 108.802C289.191 99.0484 326.265 110.305 351.148 135.135C385.113 126.072 422.85 134.862 449.492 161.505C476.136 188.149 484.925 225.888 475.862 259.85V259.854C500.696 284.735 511.95 321.81 502.198 358.207C492.447 394.602 464.161 421.084 430.215 430.217C421.083 464.162 394.603 492.448 358.206 502.199C321.812 511.951 284.734 500.693 259.852 475.864C225.887 484.927 188.15 476.137 161.507 449.495C134.864 422.851 126.073 385.111 135.136 351.149C110.304 326.266 99.0496 289.192 108.801 252.795C118.552 216.4 146.84 189.918 180.784 180.785C189.917 146.841 216.396 118.553 252.794 108.802ZM374.292 407.145C374.292 411.271 372.092 415.086 368.517 417.148L283.723 466.102C302.487 480.585 327.555 486.459 352.217 479.852C386.997 470.532 410.068 439.312 410.555 405.006V317.717C410.555 315.08 409.125 312.621 406.843 311.303L374.292 292.509V407.145ZM251.868 415.897C248.296 417.959 243.893 417.959 240.317 415.897L155.526 366.942C152.366 390.436 159.811 415.08 177.866 433.136H177.863C203.325 458.594 241.896 462.962 271.85 446.232L347.449 402.586C349.735 401.268 351.148 398.8 351.148 396.163V358.579L251.868 415.897ZM368.602 220.628C366.319 219.309 363.474 219.318 361.191 220.637L328.641 239.431L427.921 296.749C431.496 298.811 433.697 302.627 433.697 306.752V404.661C455.622 395.654 473.244 376.881 479.851 352.218C489.169 317.442 473.668 281.85 444.201 264.274L368.602 220.628ZM177.303 206.34C155.377 215.348 137.756 234.122 131.148 258.783C121.832 293.561 137.331 329.153 166.799 346.727L242.398 390.373C244.68 391.692 247.525 391.684 249.807 390.366L282.357 371.572L183.078 314.253C179.504 312.189 177.303 308.375 177.303 304.251V206.34ZM259.849 279.145V331.858L305.5 358.213L351.15 331.858V279.145L305.5 252.789L259.849 279.145ZM327.276 144.9C308.512 130.418 283.445 124.543 258.782 131.15C224.002 140.471 200.931 171.691 200.445 205.995V293.286C200.445 295.923 201.875 298.381 204.158 299.7L236.707 318.493V203.856C236.707 199.731 238.909 195.916 242.483 193.853L327.276 144.9ZM433.137 177.867C407.675 152.407 369.103 148.038 339.149 164.769L263.55 208.415C261.265 209.734 259.852 212.202 259.852 214.838V252.423L359.132 195.105C362.703 193.041 367.108 193.041 370.682 195.105L455.473 244.06C458.635 220.567 451.189 195.922 433.135 177.867H433.137Z"
      />
    </svg>
  )
}

export function ClaudeIcon({ className, ...props }: IconProps) {
  return (
    <svg
      {...props}
      aria-hidden="true"
      preserveAspectRatio="xMidYMid"
      viewBox="0 0 256 257"
      className={cn('fill-provider-claude', className)}
    >
      <path d="m50.228 170.321 50.357-28.257.843-2.463-.843-1.361h-2.462l-8.426-.518-28.775-.778-24.952-1.037-24.175-1.296-6.092-1.297L0 125.796l.583-3.759 5.12-3.434 7.324.648 16.202 1.101 24.304 1.685 17.629 1.037 26.118 2.722h4.148l.583-1.685-1.426-1.037-1.101-1.037-25.147-17.045-27.22-18.017-14.258-10.37-7.713-5.25-3.888-4.925-1.685-10.758 7-7.713 9.397.649 2.398.648 9.527 7.323 20.35 15.75L94.817 91.9l3.889 3.24 1.555-1.102.195-.777-1.75-2.917-14.453-26.118-15.425-26.572-6.87-11.018-1.814-6.61c-.648-2.723-1.102-4.991-1.102-7.778l7.972-10.823L71.42 0 82.05 1.426l4.472 3.888 6.61 15.101 10.694 23.786 16.591 32.34 4.861 9.592 2.592 8.879.973 2.722h1.685v-1.556l1.36-18.211 2.528-22.36 2.463-28.776.843-8.1 4.018-9.722 7.971-5.25 6.222 2.981 5.12 7.324-.713 4.73-3.046 19.768-5.962 30.98-3.889 20.739h2.268l2.593-2.593 10.499-13.934 17.628-22.036 7.778-8.749 9.073-9.657 5.833-4.601h11.018l8.1 12.055-3.628 12.443-11.342 14.388-9.398 12.184-13.48 18.147-8.426 14.518.778 1.166 2.01-.194 30.46-6.481 16.462-2.982 19.637-3.37 8.88 4.148.971 4.213-3.5 8.62-20.998 5.184-24.628 4.926-36.682 8.685-.454.324.519.648 16.526 1.555 7.065.389h17.304l32.21 2.398 8.426 5.574 5.055 6.805-.843 5.184-12.962 6.611-17.498-4.148-40.83-9.721-14-3.5h-1.944v1.167l11.666 11.406 21.387 19.314 26.767 24.887 1.36 6.157-3.434 4.86-3.63-.518-23.526-17.693-9.073-7.972-20.545-17.304h-1.36v1.814l4.73 6.935 25.017 37.59 1.296 11.536-1.814 3.76-6.481 2.268-7.13-1.297-14.647-20.544-15.1-23.138-12.185-20.739-1.49.843-7.194 77.448-3.37 3.953-7.778 2.981-6.48-4.925-3.436-7.972 3.435-15.749 4.148-20.544 3.37-16.333 3.046-20.285 1.815-6.74-.13-.454-1.49.194-15.295 20.999-23.267 31.433-18.406 19.702-4.407 1.75-7.648-3.954.713-7.064 4.277-6.286 25.47-32.405 15.36-20.092 9.917-11.6-.065-1.686h-.583L44.07 198.125l-12.055 1.555-5.185-4.86.648-7.972 2.463-2.593 20.35-13.999-.064.065Z" />
    </svg>
  )
}

const ANTIGRAVITY_SHAPE =
  'M21.751 22.607c1.34 1.005 3.35.335 1.508-1.508C17.73 15.74 18.904 1 12.037 1 5.17 1 6.342 15.74.815 21.1c-2.01 2.009.167 2.511 1.507 1.506 5.192-3.517 4.857-9.714 9.715-9.714 4.857 0 4.522 6.197 9.714 9.715z'

const ANTIGRAVITY_GLOWS = [
  {
    name: 'yellow',
    fill: '#FFE432',
    blur: 1.117,
    region: [-3.288, -11.917, 19.838, 17.587],
    d: 'M-1.018-3.992c-.408 3.591 2.686 6.89 6.91 7.37 4.225.48 7.98-2.043 8.387-5.633.408-3.59-2.686-6.89-6.91-7.37-4.225-.479-7.98 2.043-8.387 5.633z',
  },
  {
    name: 'red',
    fill: '#FC413D',
    blur: 5.4,
    region: [4.251, -13.493, 38.9, 38.565],
    d: 'M15.269 7.747c1.058 4.557 5.691 7.374 10.348 6.293 4.657-1.082 7.575-5.653 6.516-10.21-1.058-4.556-5.691-7.374-10.348-6.292-4.657 1.082-7.575 5.653-6.516 10.21z',
  },
  {
    name: 'green',
    fill: '#00B95C',
    blur: 4.591,
    region: [-21.889, -10.592, 40.955, 36.517],
    d: 'M-12.443 10.804c1.338 4.703 7.36 7.11 13.453 5.378 6.092-1.733 9.947-6.95 8.61-11.652C8.282-.173 2.26-2.58-3.833-.848-9.925.884-13.78 6.1-12.443 10.804z',
  },
  {
    name: 'green-double',
    fill: '#00B95C',
    blur: 4.591,
    region: [-21.889, -10.592, 40.955, 36.517],
    d: 'M-12.443 10.804c1.338 4.703 7.36 7.11 13.453 5.378 6.092-1.733 9.947-6.95 8.61-11.652C8.282-.173 2.26-2.58-3.833-.848-9.925.884-13.78 6.1-12.443 10.804z',
  },
  {
    name: 'green-inner',
    fill: '#00B95C',
    blur: 4.591,
    region: [-19.099, -10.278, 36.632, 36.595],
    d: 'M-7.608 14.703c3.352 3.424 9.126 3.208 12.896-.483 3.77-3.69 4.108-9.459.756-12.883C2.69-2.087-3.083-1.871-6.853 1.82c-3.77 3.69-4.108 9.458-.755 12.883z',
  },
  {
    name: 'blue',
    fill: '#3186FF',
    blur: 4.363,
    region: [0.981, 8.758, 33.533, 34.087],
    d: 'M9.932 27.617c1.04 4.482 5.384 7.303 9.7 6.3 4.316-1.002 6.971-5.448 5.93-9.93-1.04-4.483-5.384-7.304-9.7-6.301-4.316 1.002-6.971 5.448-5.93 9.93z',
  },
  {
    name: 'amber',
    fill: '#FBBC04',
    blur: 3.954,
    region: [-6.143, -21.659, 35.978, 35.276],
    d: 'M2.572-8.185C.392-3.329 2.778 2.472 7.9 4.771c5.122 2.3 11.042.227 13.222-4.63 2.18-4.855-.205-10.656-5.327-12.955-5.122-2.3-11.042-.227-13.222 4.63z',
  },
  {
    name: 'blue-base',
    fill: '#3186FF',
    blur: 3.531,
    region: [-11.96, -0.46, 45.114, 46.523],
    d: 'M-3.267 38.686c-5.277-2.072 3.742-19.117 5.984-24.83 2.243-5.712 8.34-8.664 13.616-6.592 5.278 2.071 11.533 13.482 9.29 19.195-2.242 5.713-23.613 14.298-28.89 12.227z',
  },
  {
    name: 'periwinkle',
    fill: '#749BFF',
    blur: 3.159,
    region: [10.485, 0.58, 25.094, 24.054],
    d: 'M28.71 17.471c-1.413 1.649-5.1.808-8.236-1.878-3.135-2.687-4.531-6.201-3.118-7.85 1.412-1.649 5.1-.808 8.235 1.878s4.532 6.2 3.119 7.85z',
  },
  {
    name: 'red-top',
    fill: '#FC413D',
    blur: 2.669,
    region: [5.833, -12.467, 33.508, 30.007],
    d: 'M18.163 9.077c5.81 3.93 12.502 4.19 14.946.577 2.443-3.612-.287-9.727-6.098-13.658-5.81-3.931-12.502-4.19-14.946-.577-2.443 3.612.287 9.727 6.098 13.658z',
  },
  {
    name: 'pale-yellow',
    fill: '#FFEE48',
    blur: 3.303,
    region: [-8.355, -8.876, 22.194, 26.151],
    d: 'M-.915 2.684c-1.44 3.473-.97 6.967 1.05 7.804 2.02.837 4.824-1.3 6.264-4.772 1.44-3.473.97-6.967-1.05-7.804-2.02-.837-4.824 1.3-6.264 4.772z',
  },
] as const

export function AntigravityIcon({ className, ...props }: IconProps) {
  const id = useId()
  return (
    <svg {...props} aria-hidden="true" viewBox="0 0 24 24" className={className}>
      <defs>
        <mask id={`${id}shape`} maskUnits="userSpaceOnUse" x="0" y="1" width="24" height="23">
          <path fill="#fff" d={ANTIGRAVITY_SHAPE} />
        </mask>
        {ANTIGRAVITY_GLOWS.map(({ name, blur, region: [x, y, width, height] }) => (
          <filter
            key={name}
            id={`${id}${name}`}
            filterUnits="userSpaceOnUse"
            colorInterpolationFilters="sRGB"
            x={x}
            y={y}
            width={width}
            height={height}
          >
            <feGaussianBlur stdDeviation={blur} />
          </filter>
        ))}
      </defs>
      <g mask={`url(#${id}shape)`}>
        {ANTIGRAVITY_GLOWS.map(({ name, fill, d }) => (
          <path key={name} fill={fill} d={d} filter={`url(#${id}${name})`} />
        ))}
      </g>
    </svg>
  )
}

export function PiIcon({ className, ...props }: IconProps) {
  return (
    <svg {...props} aria-hidden="true" viewBox="0 0 800 800" className={cn('fill-current', className)}>
      <path
        fillRule="evenodd"
        d="M165.29 165.29H517.36V400H400V517.36H282.65V634.72H165.29ZM282.65 282.65V400H400V282.65Z"
      />
      <path d="M517.36 400H634.72V634.72H517.36Z" />
    </svg>
  )
}

export const PROVIDER_NAMES: Record<ProviderId, string> = {
  claude: 'Claude',
  codex: 'Codex',
  antigravity: 'Antigravity',
  pi: 'Pi',
}

const PROVIDER_INITIALS: Record<ProviderId, string> = { claude: 'CL', codex: 'CO', antigravity: 'AG', pi: 'PI' }

export function accentForeground(accentColor: string) {
  const channel = (offset: number) => {
    const value = Number.parseInt(accentColor.slice(offset, offset + 2), 16) / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  }
  const luminance = 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5)
  return (luminance + 0.05) / 0.05 >= 1.05 / (luminance + 0.05) ? '#000000' : '#ffffff'
}

function BareProviderIcon({ provider, className }: { provider: ProviderId; className?: string }) {
  if (provider === 'claude') return <ClaudeIcon className={cn('size-4 shrink-0', className)} />
  if (provider === 'antigravity') return <AntigravityIcon className={cn('size-4 shrink-0', className)} />
  if (provider === 'pi') return <PiIcon className={cn('size-4 shrink-0', className)} />
  return <OpenAIIcon className={cn('size-4 shrink-0', className)} />
}

export function ProviderIcon({
  provider,
  className,
  accentColor,
  badgeClassName,
}: {
  provider: ProviderId
  className?: string
  accentColor?: string | null
  badgeClassName?: string
}) {
  const fromSettings = useSetting(providerSettingKey(provider, 'accentColor'))?.value
  const accent =
    accentColor === undefined ? (typeof fromSettings === 'string' && fromSettings ? fromSettings : null) : accentColor
  if (!accent) return <BareProviderIcon provider={provider} className={className} />
  return (
    <span className="relative inline-flex shrink-0 items-center justify-center" data-provider-accent-color={accent}>
      <BareProviderIcon provider={provider} className={className} />
      <span
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute right-[-0.1875rem] bottom-[-0.1875rem] flex h-3 min-w-3 items-center justify-center rounded-full border border-card px-0.5 font-semibold text-[7px] leading-none shadow-sm',
          badgeClassName,
        )}
        style={{ backgroundColor: accent, color: accentForeground(accent) }}
      >
        {PROVIDER_INITIALS[provider]}
      </span>
    </span>
  )
}
