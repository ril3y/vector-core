/** Matrix maths: the convention, composition order, inverse and decomposition. */
import { describe, expect, test } from 'vitest'
import { about, apply, compose, decompose, identity, invert, multiply, rotate, scale, translate } from './matrix.js'
import type { Matrix, Pt } from './types.js'

const near = (a: Pt, b: Pt) => {
  expect(a[0]).toBeCloseTo(b[0], 9)
  expect(a[1]).toBeCloseTo(b[1], 9)
}
const nearM = (a: Matrix, b: Matrix) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 9))

describe('matrix', () => {
  test('apply follows x = a*x + c*y + e, y = b*x + d*y + f', () => {
    expect(apply([2, 3, 5, 7, 11, 13], [1, 10])).toEqual([2 + 50 + 11, 3 + 70 + 13])
    expect(apply(identity(), [4, -5])).toEqual([4, -5])
  })

  test('translate, scale and rotate do what their names say, with Y up and turns anticlockwise', () => {
    expect(apply(translate(3, -2), [1, 1])).toEqual([4, -1])
    expect(apply(scale(2, 3), [1, 1])).toEqual([2, 3])
    expect(apply(scale(2), [1, 1])).toEqual([2, 2])
    near(apply(rotate(90), [1, 0]), [0, 1])
    expect(rotate(90)).toEqual([0, 1, -1, 0, 0, 0])
    expect(rotate(180)).toEqual([-1, 0, 0, -1, 0, 0])
  })

  test('multiply(a, b) applies b first, then a', () => {
    const m = multiply(translate(10, 0), rotate(90))
    near(apply(m, [1, 0]), [10, 1])
    const other = multiply(rotate(90), translate(10, 0))
    near(apply(other, [1, 0]), [0, 11])
    const a: Matrix = [1, 2, 3, 4, 5, 6]
    const b: Matrix = [0.5, -1, 2, 1.5, -3, 8]
    const p: Pt = [7, -9]
    near(apply(multiply(a, b), p), apply(a, apply(b, p)))
  })

  test('a matrix times its inverse is the identity, either way round', () => {
    const m = multiply(translate(4, -7), multiply(rotate(33), scale(2, -0.5)))
    nearM(multiply(m, invert(m)), identity())
    nearM(multiply(invert(m), m), identity())
    near(apply(invert(m), apply(m, [3, 8])), [3, 8])
  })

  test('a matrix that flattens everything has no inverse', () => {
    expect(() => invert(scale(0, 1))).toThrow()
    expect(() => invert([1, 2, 2, 4, 0, 0])).toThrow()
  })

  test('about turns or scales around a chosen point, which stays put', () => {
    const m = about(rotate(90), [10, 10])
    near(apply(m, [10, 10]), [10, 10])
    near(apply(m, [11, 10]), [10, 11])
  })

  test('decompose reads back position, turn, scale and skew, and compose rebuilds the matrix', () => {
    const m = multiply(translate(4, -7), multiply(rotate(30), scale(2, 3)))
    const d = decompose(m)
    near(d.translate, [4, -7])
    expect(d.rotation_deg).toBeCloseTo(30)
    expect(d.scale_x).toBeCloseTo(2)
    expect(d.scale_y).toBeCloseTo(3)
    expect(d.skew_deg).toBeCloseTo(0)
    nearM(compose(d), m)

    const skewed: Matrix = [1, 0.2, 0.7, 1.5, 3, 4]
    nearM(compose(decompose(skewed)), skewed)
  })

  test('a mirror shows as a negative scale on Y', () => {
    const d = decompose(scale(1, -1))
    expect(d.scale_x).toBeCloseTo(1)
    expect(d.scale_y).toBeCloseTo(-1)
    expect(d.rotation_deg).toBeCloseTo(0)
    nearM(compose(decompose(scale(-2, 1))), scale(-2, 1))
  })
})
