import { FeaturedTutors, TrendingCourses } from '@/components/home/featured-tutors'
import { Hero } from '@/components/home/hero'
import { HowItWorks, WhyChoose } from '@/components/home/how-it-works'
import { PopularSubjects } from '@/components/home/popular-subjects'
import { StatsBand } from '@/components/home/stats-band'
import { Faq, Testimonials, TutorCta } from '@/components/home/testimonials-faq'

export const dynamic = 'force-dynamic'

export default function HomePage() {
  return (
    <>
      <Hero />
      <PopularSubjects />
      <FeaturedTutors />
      <TrendingCourses />
      <HowItWorks />
      <WhyChoose />
      <StatsBand />
      <Testimonials />
      <TutorCta />
      <Faq />
    </>
  )
}
