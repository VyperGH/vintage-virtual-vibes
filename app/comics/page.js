'use client'

import { useState } from 'react'

// Add new episodes to the END of this list. Newest = last.
const episodes = [
  {
    title: "Red House",
    image: "/comics/RedHouse.jpeg",
    date: "December 10, 2026",
  },
  {
    title: "Vyp's Big Buck",
    image: "/comics/VypsBigBuck.jpeg",
    date: "December 21, 2026",
  },
    {
    title: "Distrought SSL",
    image: "/comics/DistroughtSSL.jpeg",
    date: "December 21, 2026",
  },
      {
    title: "Distrought Get's Knocked",
    image: "/comics/DistroughtGetsKnocked.jpeg",
    date: "December 22, 2026",
  },
        {
    title: "Merry Christmas!",
    image: "/comics/Christmas2026.jpeg",
    date: "December 25, 2026",
  },
]
]

export default function Comics() {
  const [current, setCurrent] = useState(episodes.length - 1)
  const episode = episodes[current]

  const btn =
    "px-6 py-3 rounded-lg font-semibold transition bg-purple-600 hover:bg-purple-700 text-white disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:bg-purple-600"

  return (
    <div className="min-h-screen bg-gradient-to-b from-black via-gray-900 to-purple-900">
      <div className="container mx-auto px-4 pt-40 pb-16">
        <div className="text-center mb-12">
          <h1 className="text-5xl font-bold text-amber-400 mb-2">Only Daddies</h1>
          <h2 className="text-2xl font-semibold text-orange-300 mb-6">Tales from the Discord</h2>
          <p className="text-gray-200 max-w-2xl mx-auto">
            Welcome to the most chaotic channel in the Discord. Transcribed, illustrated, and regrettably accurate.
          </p>
        </div>

        <div className="max-w-3xl mx-auto bg-gradient-to-b from-purple-900 via-purple-800 to-black rounded-lg p-6">
          <h3 className="text-2xl font-bold text-white text-center">{episode.title}</h3>
          <p className="text-gray-300 text-sm text-center mb-4">{episode.date}</p>

          <img
            src={episode.image}
            alt={`Only Daddies comic: ${episode.title}`}
            className="w-full h-auto rounded-lg"
          />

          <div className="flex items-center justify-between mt-6">
            <button className={btn} onClick={() => setCurrent(current - 1)} disabled={current === 0}>
              ← Previous
            </button>
            <span className="text-amber-400 font-semibold">
              Episode {current + 1} of {episodes.length}
            </span>
            <button
              className={btn}
              onClick={() => setCurrent(current + 1)}
              disabled={current === episodes.length - 1}
            >
              Next →
            </button>
          </div>
        </div>

        <div className="text-center mt-10">
          <a href="/" className="text-amber-400 hover:text-orange-300 transition">
            ← Back to Vintage Virtual Vibes
          </a>
        </div>
      </div>
    </div>
  )
}