object ReviewQuotaChecks {
  def main(args: Array[String]): Unit = {
    var checked = 0
    for (limit <- 0 to 100; used <- 0 to limit) {
      val result = ReviewQuota.remaining(limit, used)
      assert(result >= 0 && result + used == limit)
      checked += 1
    }
    for ((limit, used) <- List((5, -1), (5, 6), (101, 0))) {
      val rejected = try {
        ReviewQuota.remaining(limit, used)
        false
      } catch {
        case _: IllegalArgumentException => true
      }
      assert(rejected)
    }
    println(s"$checked valid inputs checked; 3 invalid inputs rejected")
  }
}
