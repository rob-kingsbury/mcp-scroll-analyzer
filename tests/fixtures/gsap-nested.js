// Nested ScrollTrigger config - tests AST parsing
gsap.to(".hero", {
  y: 100,
  opacity: 0.5,
  duration: 1,
  scrollTrigger: {
    trigger: ".hero",
    start: "top 80%",
    end: "bottom 20%",
    scrub: { smoothing: 0.5 },
    markers: true
  }
});

gsap.timeline({
  scrollTrigger: {
    trigger: ".container",
    start: "top top",
    end: "+=500",
    scrub: 1,
    pin: true
  }
})
.to(".box-1", { x: 100, rotate: 360 })
.to(".box-2", { y: -100, scale: 1.5 }, "<0.2");
