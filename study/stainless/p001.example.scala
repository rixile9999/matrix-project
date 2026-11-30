object ReviewQuota {
  def remaining(limit: Int, used: Int): Int = {
    require(0 <= used && used <= limit && limit <= 100)
    limit - used
  }.ensuring(result =>
    0 <= result && result <= limit && result + used == limit
  )
}
